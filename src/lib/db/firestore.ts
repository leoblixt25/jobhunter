import "server-only";

import { createHash, randomUUID } from "node:crypto";
import {
  restBeginTransaction,
  restCommit,
  restGet,
  restList,
  restRollback,
  restRunQuery,
  type RestRow,
} from "@/lib/db/firestore-rest";

export type Row = Record<string, unknown>;

export const USER_COLLECTIONS = [
  "profile",
  "preferences",
  "employments",
  "educations",
  "skills",
  "languages",
  "certifications",
  "documents",
  "aiGenerationRuns",
  "documentExtractions",
  "careerFacts",
  "jobSources",
  "jobs",
  "jobDiscoveryRuns",
  "jobMatches",
  "jobUserStates",
  "generatedDocuments",
  "generatedDocumentExports",
  "applicationAnswers",
  "answerLibrary",
  "applications",
  "applicationArtifacts",
  "applicationApprovals",
  "submissions",
  "submissionAttempts",
  "savedSearches",
  "searchSchedules",
  "automationRuns",
  "automationTasks",
  "automationEvents",
  "userDeletionRequests",
  "dataExportRequests",
] as const;

export type UserCollection = (typeof USER_COLLECTIONS)[number];
export type GlobalCollection = "users" | "auditEvents" | "automationLocks";

export type ListOptions = {
  where?: Record<string, unknown>;
  orderBy?: string;
  direction?: "asc" | "desc";
  limit?: number;
  offset?: number;
};

export type FirestoreTx = {
  get: (userId: string, collection: UserCollection, id: string) => Promise<Row | null>;
  getGlobal: (collection: GlobalCollection, id: string) => Promise<Row | null>;
  list: (
    userId: string,
    collection: UserCollection,
    options?: ListOptions,
  ) => Promise<Row[]>;
  listGlobal: (collection: GlobalCollection, options?: ListOptions) => Promise<Row[]>;
  set: (userId: string, collection: UserCollection, id: string, data: Row) => void;
  setGlobal: (collection: GlobalCollection, id: string, data: Row) => void;
  update: (userId: string, collection: UserCollection, id: string, patch: Row) => void;
  updateGlobal: (collection: GlobalCollection, id: string, patch: Row) => void;
  delete: (userId: string, collection: UserCollection, id: string) => void;
  deleteGlobal: (collection: GlobalCollection, id: string) => void;
  logAudit: (
    userId: string,
    eventType: string,
    entityType: string,
    payload?: Row,
  ) => void;
};

export function nowIso(): string {
  return new Date().toISOString();
}

export function newId(): string {
  return randomUUID();
}

/** Deterministic Firestore document ID used to enforce unique constraints. */
export function deterministicId(
  ...parts: Array<string | number | null | undefined>
): string {
  const input = parts
    .map((part) => (part === null || part === undefined ? "" : String(part)))
    .join("\u0000");
  return createHash("sha256").update(input).digest("hex");
}

export function userDocument(
  userId: string,
  collection: UserCollection,
  id: string,
): string {
  return `users/${userId}/${collection}/${id}`;
}

export function userCollection(userId: string, collection: UserCollection): string {
  return `users/${userId}/${collection}`;
}

export function globalDocument(collection: GlobalCollection, id: string): string {
  return `${collection}/${id}`;
}

export function globalCollection(collection: GlobalCollection): string {
  return collection;
}

function matches(row: Row, where?: Record<string, unknown>): boolean {
  if (!where) return true;
  return Object.entries(where).every(([key, expected]) => {
    const actual = row[key];
    if (expected === undefined) return actual === undefined;
    if (expected === null) return actual === null || actual === undefined;
    if (Array.isArray(expected)) return expected.includes(actual);
    return JSON.stringify(actual) === JSON.stringify(expected);
  });
}

function sortRows(rows: Row[], options?: ListOptions): Row[] {
  const { orderBy, direction = "asc", offset = 0, limit } = options ?? {};
  let result = rows;
  if (orderBy) {
    result = [...rows].sort((a, b) => {
      const left = a[orderBy];
      const right = b[orderBy];
      if (left === right) return 0;
      if (left === null || left === undefined) return 1;
      if (right === null || right === undefined) return -1;
      const comparison =
        typeof left === "number" && typeof right === "number"
          ? left - right
          : String(left).localeCompare(String(right));
      return direction === "desc" ? -comparison : comparison;
    });
  }
  if (offset > 0) result = result.slice(offset);
  if (limit !== undefined && limit >= 0) result = result.slice(0, limit);
  return result;
}

function withDefaults(
  data: Row,
  now: string,
  isCreate: boolean,
  existingCreatedAt?: unknown,
): Row {
  const result: Row = {};
  for (const [key, value] of Object.entries(data)) {
    if (value !== undefined) result[key] = value;
  }
  if (result.created_at === undefined) {
    result.created_at = !isCreate && existingCreatedAt ? existingCreatedAt : now;
  }
  if (result.updated_at === undefined) result.updated_at = now;
  return result;
}

async function filterOptions(
  rows: Row[],
  options?: ListOptions & { filters?: Array<{ field: string; value: unknown }> },
): Promise<Row[]> {
  let result = rows.filter((row) => matches(row, options?.where));
  for (const filter of options?.filters ?? []) {
    result = result.filter((row) => matches(row, { [filter.field]: filter.value }));
  }
  return sortRows(result, options);
}

export async function getRow(
  userId: string,
  collection: UserCollection,
  id: string,
): Promise<Row | null> {
  return restGet(userDocument(userId, collection, id));
}

export async function getGlobalRow(
  collection: GlobalCollection,
  id: string,
): Promise<Row | null> {
  return restGet(globalDocument(collection, id));
}

export async function listRows(
  userId: string,
  collection: UserCollection,
  options?: ListOptions,
): Promise<Row[]> {
  return filterOptions(await restList(userCollection(userId, collection)), options);
}

export async function listGlobalRows(
  collection: GlobalCollection,
  options?: ListOptions,
): Promise<Row[]> {
  return filterOptions(await restList(globalCollection(collection)), options);
}

export async function saveRow(
  userId: string,
  collection: UserCollection,
  id: string,
  data: Row,
): Promise<Row> {
  const path = userDocument(userId, collection, id);
  const existing = await restGet(path);
  const payload = withDefaults(data, nowIso(), !existing, existing?.created_at);
  await restCommit([{ kind: "set", path, data: payload }]);
  return { ...payload, id };
}

export async function saveGlobalRow(
  collection: GlobalCollection,
  id: string,
  data: Row,
): Promise<Row> {
  const path = globalDocument(collection, id);
  const existing = await restGet(path);
  const payload = withDefaults(data, nowIso(), !existing, existing?.created_at);
  await restCommit([{ kind: "set", path, data: payload }]);
  return { ...payload, id };
}

export async function patchRow(
  userId: string,
  collection: UserCollection,
  id: string,
  patch: Row,
): Promise<Row | null> {
  const path = userDocument(userId, collection, id);
  const existing = await restGet(path);
  if (!existing) return null;
  const payload = withDefaults(patch, nowIso(), false, existing.created_at);
  await restCommit([{ kind: "update", path, patch: payload }]);
  return { ...existing, ...payload };
}

export async function patchGlobalRow(
  collection: GlobalCollection,
  id: string,
  patch: Row,
): Promise<Row | null> {
  const path = globalDocument(collection, id);
  const existing = await restGet(path);
  if (!existing) return null;
  const payload = withDefaults(patch, nowIso(), false, existing.created_at);
  await restCommit([{ kind: "update", path, patch: payload }]);
  return { ...existing, ...payload };
}

export async function removeRow(
  userId: string,
  collection: UserCollection,
  id: string,
): Promise<void> {
  await restCommit([{ kind: "delete", path: userDocument(userId, collection, id) }]);
}

export async function removeGlobalRow(
  collection: GlobalCollection,
  id: string,
): Promise<void> {
  await restCommit([{ kind: "delete", path: globalDocument(collection, id) }]);
}

/** All reads must happen before writes inside the transaction callback (Firestore requirement). */
export async function withTransaction<T>(
  fn: (tx: FirestoreTx) => Promise<T>,
): Promise<T> {
  const transaction = await restBeginTransaction();
  const writes: Array<{
    kind: "set" | "update" | "delete";
    path: string;
    data?: Row;
  }> = [];
  try {
    const tx: FirestoreTx = {
      get: (userId, collection, id) =>
        restGet(userDocument(userId, collection, id), transaction),
      getGlobal: (collection, id) => restGet(globalDocument(collection, id), transaction),
      list: async (userId, collection, options) =>
        filterOptions(
          await restList(userCollection(userId, collection), transaction),
          options,
        ),
      listGlobal: async (collection, options) =>
        filterOptions(await restList(globalCollection(collection), transaction), options),
      set: (userId, collection, id, data) => {
        writes.push({
          kind: "set",
          path: userDocument(userId, collection, id),
          data: withDefaults(data, nowIso(), true),
        });
      },
      setGlobal: (collection, id, data) => {
        writes.push({
          kind: "set",
          path: globalDocument(collection, id),
          data: withDefaults(data, nowIso(), true),
        });
      },
      update: (userId, collection, id, patch) => {
        writes.push({
          kind: "update",
          path: userDocument(userId, collection, id),
          data: withDefaults(patch, nowIso(), false),
        });
      },
      updateGlobal: (collection, id, patch) => {
        writes.push({
          kind: "update",
          path: globalDocument(collection, id),
          data: withDefaults(patch, nowIso(), false),
        });
      },
      delete: (userId, collection, id) => {
        writes.push({ kind: "delete", path: userDocument(userId, collection, id) });
      },
      deleteGlobal: (collection, id) => {
        writes.push({ kind: "delete", path: globalDocument(collection, id) });
      },
      logAudit: (userId, eventType, entityType, payload) => {
        writes.push({
          kind: "set",
          path: globalDocument("auditEvents", newId()),
          data: withDefaults(
            {
              user_id: userId,
              event_type: eventType,
              entity_type: entityType,
              payload: payload ?? {},
            },
            nowIso(),
            true,
          ),
        });
      },
    };
    const result = await fn(tx);
    await restCommit(
      writes.map((write): Parameters<typeof restCommit>[0][number] => {
        if (write.kind === "delete") return { kind: "delete", path: write.path };
        if (write.kind === "update") {
          return { kind: "update", path: write.path, patch: write.data ?? {} };
        }
        return { kind: "set", path: write.path, data: write.data ?? {} };
      }),
      transaction,
    );
    return result;
  } catch (error) {
    await restRollback(transaction);
    throw error;
  }
}

export async function appendAuditEvent(
  userId: string,
  eventType: string,
  entityType: string,
  payload?: Row,
): Promise<void> {
  await saveGlobalRow("auditEvents", newId(), {
    user_id: userId,
    event_type: eventType,
    entity_type: entityType,
    payload: payload ?? {},
  });
}

export async function deleteUserAuditEvents(userId: string): Promise<number> {
  const rows = await listGlobalRows("auditEvents", { where: { user_id: userId } });
  await restCommit(
    rows.map((row) => ({ kind: "delete", path: `auditEvents/${row.id}` })),
  );
  return rows.length;
}

/** Deletes all user-owned subcollections in batches (used by account deletion). */
export async function deleteUserCollections(userId: string): Promise<number> {
  let deleted = 0;
  for (const collection of USER_COLLECTIONS) {
    const rows = await restList(userCollection(userId, collection));
    await restCommit(
      rows.map((row) => ({
        kind: "delete" as const,
        path: userDocument(userId, collection, String(row.id)),
      })),
    );
    deleted += rows.length;
  }
  await removeGlobalRow("users", userId);
  return deleted;
}

// --- Lightweight SDK-compatible facade for any remaining direct SDK-style calls ---

export type RestDocRef = {
  id: string;
  path: string;
  get: () => Promise<{
    id: string;
    exists: boolean;
    data: () => Row | undefined;
  }>;
  set: (data: Row) => Promise<void>;
  update: (data: Row) => Promise<void>;
  delete: () => Promise<void>;
};

export type RestQuery = {
  where: (field: string, op: string, value: unknown) => RestQuery;
  limit: (n: number) => RestQuery;
  get: () => Promise<{
    empty: boolean;
    docs: Array<{ id: string; data: () => Row; ref: RestDocRef }>;
  }>;
};

export type FirestoreDbLike = {
  collection: (path: string) => RestQuery & { doc: (id: string) => RestDocRef };
  collectionGroup: (collectionId: string) => RestQuery;
  doc: (path: string) => RestDocRef;
  batch: () => {
    delete: (ref: RestDocRef) => void;
    set: (ref: RestDocRef, data: Row) => void;
    commit: () => Promise<void>;
  };
};

function stripMeta(row: Row): Row {
  const result: Row = { ...row };
  delete result.id;
  delete result.path;
  return result;
}

function makeDocRef(path: string): RestDocRef {
  const id = decodeURIComponent(path.split("/").pop() ?? "");
  return {
    id,
    path,
    get: async () => {
      const row = await restGet(path);
      return {
        id,
        exists: Boolean(row),
        data: () => (row ?? undefined) as Row | undefined,
      };
    },
    set: async (data) => {
      await restCommit([{ kind: "set", path, data }]);
    },
    update: async (patch) => {
      await restCommit([{ kind: "update", path, patch }]);
    },
    delete: async () => {
      await restCommit([{ kind: "delete", path }]);
    },
  };
}

export function getFirestoreDb(): FirestoreDbLike {
  const collection = (path: string): RestQuery & { doc: (id: string) => RestDocRef } => {
    const filters: Array<{ field: string; value: unknown }> = [];
    let max: number | undefined;
    const query: RestQuery = {
      where: (field, op, value) => {
        if (op === "==") filters.push({ field, value });
        return query;
      },
      limit: (n) => {
        max = n;
        return query;
      },
      get: async () => {
        let rows = await filterOptions(await restList(path), { filters });
        if (max !== undefined) rows = rows.slice(0, max);
        return {
          empty: rows.length === 0,
          docs: (rows as RestRow[]).map((row) => ({
            id: String(row.id),
            data: () => stripMeta(row),
            ref: makeDocRef(row.path ?? `${path}/${String(row.id)}`),
          })),
        };
      },
    };
    return Object.assign(query, { doc: (id: string) => makeDocRef(`${path}/${id}`) });
  };

  const collectionGroup = (collectionId: string): RestQuery => {
    const filters: Array<{ field: string; value: unknown }> = [];
    let max: number | undefined;
    const query: RestQuery = {
      where: (field, op, value) => {
        if (op === "==") filters.push({ field, value });
        return query;
      },
      limit: (n) => {
        max = n;
        return query;
      },
      get: async () => {
        let rows = await filterOptions(await restRunQuery(collectionId), { filters });
        if (max !== undefined) rows = rows.slice(0, max);
        return {
          empty: rows.length === 0,
          docs: (rows as RestRow[]).map((row) => ({
            id: String(row.id),
            data: () => stripMeta(row),
            ref: makeDocRef(String(row.path ?? row.id)),
          })),
        };
      },
    };
    return query;
  };

  return {
    collection,
    collectionGroup,
    doc: makeDocRef,
    batch: () => {
      const writes: Array<{
        kind: "set" | "update" | "delete";
        path: string;
        data?: Row;
      }> = [];
      return {
        delete: (ref) => writes.push({ kind: "delete", path: ref.path }),
        set: (ref, data) => writes.push({ kind: "set", path: ref.path, data }),
        commit: async () => {
          await restCommit(
            writes.map((write): Parameters<typeof restCommit>[0][number] => {
              if (write.kind === "delete") return { kind: "delete", path: write.path };
              if (write.kind === "update") {
                return { kind: "update", path: write.path, patch: write.data ?? {} };
              }
              return { kind: "set", path: write.path, data: write.data ?? {} };
            }),
          );
        },
      };
    },
  };
}
