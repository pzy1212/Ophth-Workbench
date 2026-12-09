import { emptySubmissionsResponse } from "@/lib/submissions-contract";
import { mutateSubmissionCatalog, readSubmissionCatalog, submissionsEnabled } from "@/lib/server/submissions";
import { requireSyncSession } from "@/lib/server/sync-auth";
import { syncConfig, SyncHttpError } from "@/lib/server/sync-config";
import { syncPool } from "@/lib/server/sync-database";
import { readSyncJson, syncError, syncJson, validateSyncRequest } from "@/lib/server/sync-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  try {
    const config = submissionsEnabled() ? syncConfig() : null;
    if (!config) return syncJson(emptySubmissionsResponse());
    validateSyncRequest(request, config);
    const pool = syncPool(config);
    await requireSyncSession(request, pool);
    return syncJson(await readSubmissionCatalog(pool));
  } catch (error) { return syncError(error); }
}

export async function POST(request: Request): Promise<Response> {
  try {
    const config = submissionsEnabled() ? syncConfig() : null;
    if (!config) throw new SyncHttpError(503, "unavailable");
    validateSyncRequest(request, config, true);
    const pool = syncPool(config);
    await requireSyncSession(request, pool);
    return syncJson(await mutateSubmissionCatalog(pool, await readSyncJson(request, 8 * 1024)));
  } catch (error) { return syncError(error); }
}
