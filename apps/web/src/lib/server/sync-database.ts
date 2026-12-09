import "server-only";
import { Pool, type PoolClient } from "pg";
import type { SyncConfig } from "./sync-config";

let currentPool: Pool | null = null;
let currentUrl: string | null = null;

export function syncPool(config: Pick<SyncConfig, "databaseUrl">): Pool {
  if (!currentPool || currentUrl !== config.databaseUrl) {
    const previous = currentPool;
    currentPool = new Pool({ connectionString: config.databaseUrl, max: 5, connectionTimeoutMillis: 5_000, idleTimeoutMillis: 30_000, statement_timeout: 15_000 });
    currentPool.on("error", () => { /* Never log database errors, SQL parameters, or connection strings. */ });
    currentUrl = config.databaseUrl;
    if (previous) void previous.end().catch(() => undefined);
  }
  return currentPool;
}

export async function syncTransaction<T>(pool: Pool, action: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL statement_timeout = '15s'");
    const result = await action(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

export async function closeSyncPool(): Promise<void> {
  const pool = currentPool;
  currentPool = null;
  currentUrl = null;
  await pool?.end();
}
