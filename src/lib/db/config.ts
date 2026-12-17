import "server-only";

import { z } from "zod";
import { getServerEnv } from "@/env";

/**
 * SQL Connect / PostgreSQL configuration structure.
 *
 * This module defines the expected configuration shape for the database layer.
 * The live `pg` pool is created in `src/lib/db/client.ts`.
 *
 * SQL Connect / Cloud SQL wiring is exposed through `DATABASE_URL` and the
 * `SQL_CONNECT_*` variables; repository operations are in `src/lib/db/repositories`.
 */
const sqlConnectSchema = z.object({
  databaseUrl: z.string().min(1).optional(),
  instance: z.string().min(1).optional(),
  database: z.string().min(1).optional(),
  ssl: z.boolean().default(true),
  maxPoolSize: z.number().int().positive().default(10),
  idleTimeoutMs: z.number().int().positive().default(30_000),
  connectionTimeoutMs: z.number().int().positive().default(10_000),
});

export type SqlConnectConfig = z.infer<typeof sqlConnectSchema>;

export function getSqlConnectConfig(): SqlConnectConfig {
  const env = getServerEnv();

  return sqlConnectSchema.parse({
    databaseUrl: env.DATABASE_URL,
    instance: env.SQL_CONNECT_INSTANCE,
    database: env.SQL_CONNECT_DATABASE,
    ssl: env.NODE_ENV === "production",
    maxPoolSize: 10,
    idleTimeoutMs: 30_000,
    connectionTimeoutMs: 10_000,
  });
}

export function isDatabaseConfigured(): boolean {
  const config = getSqlConnectConfig();
  return Boolean(config.databaseUrl ?? (config.instance && config.database));
}
