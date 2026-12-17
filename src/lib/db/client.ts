import "server-only";

import { Pool, type PoolClient, type QueryResultRow } from "pg";
import { getSqlConnectConfig } from "./config";

let pool: Pool | null = null;

export function isPersistenceConfigured(): boolean {
  try {
    const config = getSqlConnectConfig();
    return Boolean(config.databaseUrl || (config.instance && config.database));
  } catch {
    return false;
  }
}

function getPool(): Pool {
  if (pool) return pool;

  const config = getSqlConnectConfig();
  const connectionString =
    config.databaseUrl ?? `postgresql://${config.instance}/${config.database}`;

  if (!connectionString) {
    throw new Error("PostgreSQL / SQL Connect is not configured.");
  }

  pool = new Pool({
    connectionString,
    max: config.maxPoolSize,
    idleTimeoutMillis: config.idleTimeoutMs,
    connectionTimeoutMillis: config.connectionTimeoutMs,
    ssl: config.ssl ? { rejectUnauthorized: true } : undefined,
  });

  return pool;
}

export async function query<T extends QueryResultRow>(
  text: string,
  values: unknown[] = [],
): Promise<{ rows: T[]; rowCount: number }> {
  const result = await getPool().query<T>(text, values);
  return { rows: result.rows, rowCount: result.rowCount ?? 0 };
}

export async function transaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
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
}
