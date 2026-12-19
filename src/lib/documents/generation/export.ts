import "server-only";

import { createHash } from "node:crypto";
import { Document, HeadingLevel, Packer, Paragraph } from "docx";
import PDFDocument from "pdfkit";
import {
  createExport,
  findExport,
  getGeneratedDocument,
  type ExportFormat,
  type GeneratedDocumentExport,
  type GeneratedDocumentRecord,
} from "@/lib/db/repositories/generated-documents";
import { AppError } from "@/lib/errors";
import { getGeneratedExportUrl, uploadGeneratedExport } from "@/lib/documents/storage";
import type { GeneratedContent } from "@/lib/validation/document-generation";

const MIME_TYPES: Record<ExportFormat, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

const SOURCE_HEADINGS = {
  en: "Verified source facts",
  es: "Datos verificados de origen",
};

function stableHash(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function safeFileName(value: string): string {
  return value
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .replace(/_+/g, "_")
    .slice(0, 120);
}

function exportFileName(record: GeneratedDocumentRecord, format: ExportFormat): string {
  return safeFileName(
    `${record.artifactType}-${record.language}-${record.templateId}-v${record.version}.${format}`,
  );
}

function allParagraphs(content: GeneratedContent): string[] {
  return content.sections.flatMap((section) => [
    section.heading,
    ...section.items.map((item) => item.text),
  ]);
}

function sourceLines(record: GeneratedDocumentRecord): string[] {
  return record.sourceFacts.map(
    (fact) =>
      `${fact.category}: ${fact.description}${fact.evidence ? ` (${fact.evidence})` : ""}`,
  );
}

async function renderPdf(record: GeneratedDocumentRecord): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 50, size: "A4" });
    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    doc.font("Helvetica-Bold").fontSize(18).text(record.content.title);
    if (record.content.subtitle) {
      doc.moveDown(0.25).font("Helvetica").fontSize(10).text(record.content.subtitle);
    }

    for (const section of record.content.sections) {
      doc.moveDown().font("Helvetica-Bold").fontSize(13).text(section.heading);
      for (const item of section.items) {
        doc.moveDown(0.2).font("Helvetica").fontSize(10).text(`- ${item.text}`);
      }
    }

    doc
      .moveDown()
      .font("Helvetica-Bold")
      .fontSize(12)
      .text(SOURCE_HEADINGS[record.language]);
    doc.font("Helvetica").fontSize(8);
    for (const line of sourceLines(record)) {
      doc.moveDown(0.1).text(`- ${line}`);
    }
    doc.end();
  });
}

async function renderDocx(record: GeneratedDocumentRecord): Promise<Buffer> {
  const children: Paragraph[] = [
    new Paragraph({ text: record.content.title, heading: HeadingLevel.HEADING_1 }),
  ];
  if (record.content.subtitle) {
    children.push(new Paragraph({ text: record.content.subtitle }));
  }
  for (const section of record.content.sections) {
    children.push(
      new Paragraph({ text: section.heading, heading: HeadingLevel.HEADING_2 }),
    );
    for (const item of section.items) {
      children.push(new Paragraph({ text: item.text, bullet: { level: 0 } }));
    }
  }
  children.push(
    new Paragraph({
      text: SOURCE_HEADINGS[record.language],
      heading: HeadingLevel.HEADING_2,
    }),
  );
  for (const line of sourceLines(record)) {
    children.push(new Paragraph({ text: line, bullet: { level: 0 } }));
  }

  const document = new Document({ sections: [{ children }] });
  return Packer.toBuffer(document);
}

export type GeneratedExportResult = GeneratedDocumentExport & {
  url: string;
  expiresAt: string;
};

export async function exportGeneratedDocument(
  userId: string,
  generationId: string,
  format: ExportFormat,
): Promise<GeneratedExportResult> {
  const record = await getGeneratedDocument(userId, generationId);
  const contentHash = stableHash({
    content: record.content,
    sourceFacts: record.sourceFacts,
    language: record.language,
    version: record.version,
  });

  let existing = await findExport(userId, generationId, format, contentHash);
  if (!existing) {
    const bytes = format === "pdf" ? await renderPdf(record) : await renderDocx(record);
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    const fileName = exportFileName(record, format);
    const storagePath = await uploadGeneratedExport({
      userId,
      generationId,
      fileName,
      mimeType: MIME_TYPES[format],
      bytes,
      sha256,
    });
    try {
      existing = await createExport({
        userId,
        generationId,
        format,
        contentHash,
        storagePath,
        fileName,
        mimeType: MIME_TYPES[format],
        sizeBytes: bytes.byteLength,
        sha256,
      });
    } catch (error) {
      existing = await findExport(userId, generationId, format, contentHash);
      if (!existing) throw error;
    }
  }

  const url = await getGeneratedExportUrl(userId, existing.storagePath);
  return {
    ...existing,
    url,
    expiresAt: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
  };
}

export function generatedExportFileName(
  record: GeneratedDocumentRecord,
  format: ExportFormat,
): string {
  return exportFileName(record, format);
}

export function generatedDocumentPlainText(content: GeneratedContent): string {
  return allParagraphs(content).join("\n");
}

export function assertExportFormat(value: string): ExportFormat {
  if (value === "pdf" || value === "docx") return value;
  throw new AppError("VALIDATION_ERROR", "Format must be pdf or docx.");
}
