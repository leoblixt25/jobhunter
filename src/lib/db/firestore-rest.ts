import "server-only";

import { getServerEnv } from "@/env";
import {
  FIRESTORE_SCOPE,
  getServiceAccountAccessToken,
} from "@/lib/firebase/service-account-token";

type FirestoreValue = Record<string, unknown>;
type Fields = Record<string, FirestoreValue>;

type WriteOp =
  | { kind: "set"; path: string; data: Record<string, unknown> }
  | { kind: "update"; path: string; patch: Record<string, unknown> }
  | { kind: "delete"; path: string };

export type RestRow = Record<string, unknown> & { id: string; path?: string };

function encodePath(path: string): string {
  return path
    .split("/")
    .filter(Boolean)
    .map((segment) => encodeURIComponent(segment))
    .join("/");
}

async function accessToken(): Promise<string> {
  const token = await getServiceAccountAccessToken(FIRESTORE_SCOPE);
  return token.access_token;
}

function documentsName(): string {
  const projectId = getServerEnv().FIREBASE_PROJECT_ID;
  if (!projectId) throw new Error("FIREBASE_PROJECT_ID is not configured.");
  return `projects/${encodeURIComponent(projectId)}/databases/(default)/documents`;
}

function documentsUrl(): string {
  return `https://firestore.googleapis.com/v1/${documentsName()}`;
}

/** Normalizes a relative collection/doc path or an existing REST resource name. */
function documentName(path: string): string {
  const clean = path
    .replace(/^https:\/\/firestore\.googleapis\.com\/v1\//, "")
    .replace(/^projects\/[^/]+\/databases\/[^/]+\/documents\/?/, "");
  return `${documentsName()}/${encodePath(clean)}`;
}

function toValue(value: unknown): FirestoreValue {
  if (value === null || value === undefined) return { nullValue: null };
  if (typeof value === "string") return { stringValue: value };
  if (typeof value === "boolean") return { booleanValue: value };
  if (typeof value === "number") {
    return Number.isInteger(value)
      ? { integerValue: String(value) }
      : { doubleValue: value };
  }
  if (value instanceof Date) return { timestampValue: value.toISOString() };
  if (Array.isArray(value)) {
    return { arrayValue: { values: value.map(toValue) } };
  }
  if (typeof value === "object") {
    return { mapValue: { fields: toFields(value as Record<string, unknown>) } };
  }
  return { stringValue: String(value) };
}

function toFields(data: Record<string, unknown>): Fields {
  const fields: Fields = {};
  for (const [key, value] of Object.entries(data)) {
    if (value !== undefined) fields[key] = toValue(value);
  }
  return fields;
}

function fromValue(value: FirestoreValue | undefined): unknown {
  if (!value) return null;
  if ("stringValue" in value) return value.stringValue;
  if ("integerValue" in value) return Number(value.integerValue);
  if ("doubleValue" in value) return Number(value.doubleValue);
  if ("booleanValue" in value) return value.booleanValue;
  if ("nullValue" in value) return null;
  if ("timestampValue" in value) return value.timestampValue;
  if ("arrayValue" in value) {
    const values = (value.arrayValue as { values?: FirestoreValue[] })?.values ?? [];
    return values.map(fromValue);
  }
  if ("mapValue" in value) {
    return fromFields((value.mapValue as { fields?: Fields })?.fields ?? {});
  }
  return null;
}

function fromFields(fields: Fields | undefined): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(fields ?? {})) {
    result[key] = fromValue(value);
  }
  return result;
}

function docId(name: string): string {
  return decodeURIComponent(name.split("/").pop() ?? "");
}

async function request(url: string, init: RequestInit = {}): Promise<Response> {
  const token = await accessToken();
  const headers = new Headers(init.headers);
  headers.set("authorization", `Bearer ${token}`);
  if (init.body && !headers.has("content-type"))
    headers.set("content-type", "application/json");
  return fetch(url, { ...init, headers });
}

async function ensureOk(response: Response, context: string): Promise<void> {
  if (!response.ok) {
    throw new Error(
      `Firestore ${context} failed (${response.status}): ${await response.text()}`,
    );
  }
}

export async function restGet(
  path: string,
  transaction?: string,
): Promise<RestRow | null> {
  const url = new URL(`https://firestore.googleapis.com/v1/${documentName(path)}`);
  if (transaction) url.searchParams.set("transaction", transaction);
  const response = await request(url.toString());
  if (response.status === 404) return null;
  await ensureOk(response, "get");
  const doc = (await response.json()) as { name?: string; fields?: Fields };
  const name = doc.name ?? documentName(path);
  return {
    ...fromFields(doc.fields),
    id: docId(name),
    path: name,
  };
}

export async function restList(path: string, transaction?: string): Promise<RestRow[]> {
  const rows: RestRow[] = [];
  let pageToken: string | undefined;
  do {
    const url = new URL(`https://firestore.googleapis.com/v1/${documentName(path)}`);
    url.searchParams.set("pageSize", "1000");
    if (transaction) url.searchParams.set("transaction", transaction);
    if (pageToken) url.searchParams.set("pageToken", pageToken);
    const response = await request(url.toString());
    if (response.status === 404) return rows;
    await ensureOk(response, "list");
    const page = (await response.json()) as {
      documents?: Array<{ name: string; fields?: Fields }>;
      nextPageToken?: string;
    };
    for (const doc of page.documents ?? []) {
      rows.push({ ...fromFields(doc.fields), id: docId(doc.name), path: doc.name });
    }
    pageToken = page.nextPageToken;
  } while (pageToken);
  return rows;
}

/** Collection-group query across all user subcollections with the given collectionId. */
export async function restRunQuery(
  collectionId: string,
  transaction?: string,
): Promise<RestRow[]> {
  const url = new URL(`${documentsUrl()}:runQuery`);
  if (transaction) url.searchParams.set("transaction", transaction);
  const response = await request(url.toString(), {
    method: "POST",
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId, allDescendants: true }],
      },
      ...(transaction ? { transaction } : {}),
    }),
  });
  await ensureOk(response, "runQuery");
  const results = (await response.json()) as Array<{
    document?: { name: string; fields?: Fields };
  }>;
  return results
    .filter((entry) => Boolean(entry.document))
    .map((entry) => {
      const doc = entry.document as { name: string; fields?: Fields };
      return { ...fromFields(doc.fields), id: docId(doc.name), path: doc.name };
    });
}

function toWrite(op: WriteOp): Record<string, unknown> {
  const name = documentName(op.path);
  if (op.kind === "delete") return { delete: name };
  if (op.kind === "update") {
    return {
      update: { name, fields: toFields(op.patch) },
      updateMask: { fieldPaths: Object.keys(op.patch) },
    };
  }
  return { update: { name, fields: toFields(op.data) } };
}

export async function restCommit(writes: WriteOp[], transaction?: string): Promise<void> {
  if (writes.length === 0) return;
  for (let index = 0; index < writes.length; index += 400) {
    const chunk = writes.slice(index, index + 400);
    const url = new URL(`${documentsUrl()}:commit`);
    if (transaction) url.searchParams.set("transaction", transaction);
    const response = await request(url.toString(), {
      method: "POST",
      body: JSON.stringify({
        writes: chunk.map(toWrite),
        ...(transaction ? { transaction } : {}),
      }),
    });
    await ensureOk(response, "commit");
  }
}

export async function restBeginTransaction(): Promise<string> {
  const response = await request(`${documentsUrl()}:beginTransaction`, {
    method: "POST",
    body: JSON.stringify({ options: { readWrite: {} } }),
  });
  await ensureOk(response, "beginTransaction");
  const payload = (await response.json()) as { transaction: string };
  return payload.transaction;
}

export async function restRollback(transaction: string): Promise<void> {
  try {
    await request(`${documentsUrl()}:rollback`, {
      method: "POST",
      body: JSON.stringify({ transaction }),
    });
  } catch {
    // Best-effort: transactions expire automatically on the server.
  }
}

export async function restRunTransaction<T>(
  fn: (tx: {
    get: (path: string) => Promise<RestRow | null>;
    list: (path: string) => Promise<RestRow[]>;
    set: (path: string, data: Record<string, unknown>) => void;
    update: (path: string, patch: Record<string, unknown>) => void;
    delete: (path: string) => void;
  }) => Promise<T>,
): Promise<T> {
  const transaction = await restBeginTransaction();
  const writes: WriteOp[] = [];
  try {
    const result = await fn({
      get: (path) => restGet(path, transaction),
      list: (path) => restList(path, transaction),
      set: (path, data) => writes.push({ kind: "set", path, data }),
      update: (path, patch) => writes.push({ kind: "update", path, patch }),
      delete: (path) => writes.push({ kind: "delete", path }),
    });
    await restCommit(writes, transaction);
    return result;
  } catch (error) {
    await restRollback(transaction);
    throw error;
  }
}
