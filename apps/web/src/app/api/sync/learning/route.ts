import { dailyLearningEnabled, readDailyLearningCatalog } from "@/lib/server/daily-learning";
import { requireSyncSession } from "@/lib/server/sync-auth";
import { syncConfig } from "@/lib/server/sync-config";
import { syncPool } from "@/lib/server/sync-database";
import { syncError, syncJson, validateSyncRequest } from "@/lib/server/sync-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  try {
    if (!dailyLearningEnabled()) return syncJson({ configured: false, run: null, entries: [] });
    const config = syncConfig();
    if (!config) return syncJson({ configured: false, run: null, entries: [] });
    validateSyncRequest(request, config);
    const pool = syncPool(config);
    await requireSyncSession(request, pool);
    return syncJson(await readDailyLearningCatalog(pool));
  } catch (error) {
    return syncError(error);
  }
}
