import "server-only";

import { getServerEnv } from "@/env";

type FirestoreValue = Record<string, unknown>;
type Fields = Record<string, FirestoreValue>;

type WriteOp =
  | { kind: "set"; path: string; data: Record<string, unknown> }
  | { kind: "update"; path: string; patch: Record<string, unknown> }
  | { kind: "delete"; path: string };

export type RestRow = Record<string, unknown> & { id: string; path?: string };

let cachedToken: { value: string; expiresAt: number } | null = null;

function encodePath(path: string): string {
  return path
    .split("/")
    .filter(Boolean)
    .map((segment) => encodeURIComponent(segment))
    .join("/");
}

function base64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function pemToDer(pem: string): Uint8Array {
  const body = pem
    .replace(/\\n/g, "\n")
    .replace(/-----BEGIN [A-Z ]+-----/g, "")
    .replace(/-----END [A-Z ]+-----/g, "")
    .replace(/\s+/g, "");
  const binary = atob(body);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function createAccessToken(): Promise<{ value: string; expiresAt: number }> {
  const env = getServerEnv();
  const projectId = env.FIREBASE_PROJECT_ID;
  const clientEmail = env.FIREBASE_CLIENT_EMAIL;
  const privateKey = env.FIREBASE_PRIVATE_KEY;
  if (!projectId || !clientEmail || !privateKey) {
    throw new Error(
      "Firestore Admin credentials are missing (FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY).",
    );
  }

  const now = Math.floor(Date.now() / 1000);
  const header = base64Url(
    new TextEncoder().encode(JSON.stringify({ alg: "RS256", typ: "JWT" })),
  );
  const claim = base64Url(
    new TextEncoder().encode(
      JSON.stringify({
        iss: clientEmail,
        sub: clientEmail,
        aud: "https://oauth2.googleapis.com/token",
        scope: "https://www.googleapis.com/auth/datastore",
        iat: now,
        exp: now + 3600,
      }),
    ),
  );
  const signingInput = `${header}.${claim}`;
  const key = await crypto.subtle.importKey(
    "pkcs8",
    pemToDer(privateKey) as BufferSource,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    key,
    new TextEncoder().encode(signingInput),
  );
  const assertion = `${signingInput}.${base64Url(new Uint8Array(signature))}`;

  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
  });
  if (!response.ok) {
    throw new Error(
      `Firebase OAuth token request failed (${response.status}): ${await response.text()}`,
    );
  }
  const payload = (await response.json()) as { access_token: string; expires_in: number };
  return {
    value: payload.access_token,
    expiresAt: Date.now() + Math.max(1, payload.expires_in - 300) * 1000,
  };
}

async function accessToken(): Promise<string> {
  if (!cachedToken || cachedToken.expiresAt <= Date.now()) {
    cachedToken = await createAccessToken();
  }
  return cachedToken.value;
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
