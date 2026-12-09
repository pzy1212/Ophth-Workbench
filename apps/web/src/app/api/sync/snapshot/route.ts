import { requireSyncSession } from "@/lib/server/sync-auth";
import { requireSyncConfig } from "@/lib/server/sync-config";
import { syncPool } from "@/lib/server/sync-database";
import { readSyncJson, syncError, syncJson, validateSyncRequest } from "@/lib/server/sync-http";
import { readRemoteSnapshot, validateSyncWrite, writeRemoteSnapshot } from "@/lib/server/sync-snapshot";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  try {
    const config = requireSyncConfig();
    validateSyncRequest(request, config);
    const pool = syncPool(config);
    await requireSyncSession(request, pool);
    return syncJson(await readRemoteSnapshot(pool));
  } catch (error) {
    return syncError(error);
  }
}

export async function PUT(request: Request): Promise<Response> {
  try {
    const config = requireSyncConfig();
    validateSyncRequest(request, config, true);
    const pool = syncPool(config);
    await requireSyncSession(request, pool);
    const input = validateSyncWrite(await readSyncJson(request));
    const result = await writeRemoteSnapshot(pool, input);
    return result.conflict ? syncJson({ error: "conflict", remote: result.remote }, 409) : syncJson(result.remote);
  } catch (error) {
    return syncError(error);
  }
}
