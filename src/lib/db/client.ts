import "server-only";

import { Pool, type PoolClient, type QueryResultRow } from "pg";
import { getSqlConnectConfig } from "./config";

let pool: Pool | null = null;

function isWorkersRuntime(): boolean {
  return typeof navigator !== "undefined" && navigator.userAgent === "Cloudflare-Workers";
}

export function isPersistenceConfigured(): boolean {
  try {
    const config = getSqlConnectConfig();
    return Boolean(config.databaseUrl || (config.instance && config.database));
  } catch {
    return false;
  }
}

function createPool(): Pool {
  const config = getSqlConnectConfig();
  const connectionString =
    config.databaseUrl ?? `postgresql://${config.instance}/${config.database}`;

  if (!connectionString) {
    throw new Error("PostgreSQL / SQL Connect is not configured.");
  }

  // Cloudflare Workers cannot reuse sockets across requests; use a single-use pool.
  if (isWorkersRuntime()) {
    return new Pool({
      connectionString,
      max: 1,
      maxUses: 1,
      connectionTimeoutMillis: config.connectionTimeoutMs,
      ssl: config.ssl ? { rejectUnauthorized: true } : undefined,
    });
  }

  return new Pool({
    connectionString,
    max: config.maxPoolSize,
    idleTimeoutMillis: config.idleTimeoutMs,
    connectionTimeoutMillis: config.connectionTimeoutMs,
    ssl: config.ssl ? { rejectUnauthorized: true } : undefined,
  });
}

function getPool(): Pool {
  if (isWorkersRuntime()) return createPool();
  if (pool) return pool;
  pool = createPool();
  return pool;
}

async function withPool<T>(fn: (activePool: Pool) => Promise<T>): Promise<T> {
  const activePool = getPool();
  try {
    return await fn(activePool);
  } finally {
    if (isWorkersRuntime()) await activePool.end();
  }
}

export async function query<T extends QueryResultRow>(
  text: string,
  values: unknown[] = [],
): Promise<{ rows: T[]; rowCount: number }> {
  return withPool(async (activePool) => {
    const result = await activePool.query<T>(text, values);
    return { rows: result.rows, rowCount: result.rowCount ?? 0 };
  });
}

export async function transaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  return withPool(async (activePool) => {
    const client = await activePool.connect();
    try {
      await client.query("BEGIN");
      const result = await fn(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  });
}
