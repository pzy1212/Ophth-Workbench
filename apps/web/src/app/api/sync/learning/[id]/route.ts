import { dailyLearningEnabled, readDailyLearningEntry } from "@/lib/server/daily-learning";
import { requireSyncSession } from "@/lib/server/sync-auth";
import { requireSyncConfig, SyncHttpError } from "@/lib/server/sync-config";
import { syncPool } from "@/lib/server/sync-database";
import { syncError, syncJson, validateSyncRequest } from "@/lib/server/sync-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  try {
    if (!dailyLearningEnabled()) throw new SyncHttpError(503, "unavailable");
    const config = requireSyncConfig();
    validateSyncRequest(request, config);
    const pool = syncPool(config);
    await requireSyncSession(request, pool);
    const { id } = await context.params;
    return syncJson(await readDailyLearningEntry(pool, id));
  } catch (error) {
    return syncError(error);
  }
}
