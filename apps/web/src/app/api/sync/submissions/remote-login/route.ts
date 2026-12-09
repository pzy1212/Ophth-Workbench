import { createHash } from "node:crypto";
import { request as httpRequest } from "node:http";
import path from "node:path";
import { sessionToken, requireSyncSession } from "@/lib/server/sync-auth";
import { requireSyncConfig, SyncHttpError } from "@/lib/server/sync-config";
import { syncPool } from "@/lib/server/sync-database";
import { readSyncJson, syncError, validateSyncRequest } from "@/lib/server/sync-http";
import { submissionsEnabled } from "@/lib/server/submissions";

export const runtime = "nodejs";

function relay(socketPath: string, owner: string, action: unknown): Promise<Response> {
  return new Promise((resolve, reject) => {
    const fail = () => reject(new SyncHttpError(503, "remote_unavailable"));
    const body = JSON.stringify(action);
    const outgoing = httpRequest({ socketPath, path: "/", method: "POST", agent: false, timeout: 40_000,
      headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body), "X-Workbench-Owner": owner },
    }, (response) => {
      const chunks: Buffer[] = [];
      let length = 0;
      response.on("data", (chunk: Buffer) => {
        length += chunk.length;
        if (length > 1024 * 1024) { outgoing.destroy(); fail(); return; }
        chunks.push(chunk);
      });
      response.once("error", fail);
      response.once("end", () => {
        const headers = new Headers({ "Cache-Control": "no-store, private", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer" });
        const jpeg = response.headers["content-type"] === "image/jpeg";
        headers.set("Content-Type", jpeg ? "image/jpeg" : "application/json");
        const host = response.headers["x-workbench-provider-host"];
        if (jpeg && typeof host === "string" && /^[a-z0-9.-]+$/u.test(host)) headers.set("X-Workbench-Provider-Host", host);
        if (jpeg && response.headers["x-workbench-cookie-choice"] === "required") headers.set("X-Workbench-Cookie-Choice", "required");
        resolve(new Response(new Uint8Array(Buffer.concat(chunks)), { status: response.statusCode ?? 503, headers }));
      });
    });
    outgoing.once("timeout", () => { outgoing.destroy(); fail(); });
    outgoing.once("error", fail);
    outgoing.end(body);
  });
}

export async function POST(request: Request): Promise<Response> {
  try {
    const config = requireSyncConfig();
    const origin = new URL(validateSyncRequest(request, config, true));
    const runtimeDir = process.env.WORKBENCH_RUNTIME_DIR;
    if (!submissionsEnabled() || !runtimeDir || !path.isAbsolute(runtimeDir)) throw new SyncHttpError(503, "remote_unavailable");
    if (origin.protocol !== "https:" || !origin.hostname.endsWith(".ts.net")) throw new SyncHttpError(403, "forbidden_origin");
    const token = sessionToken(request);
    if (!token) throw new SyncHttpError(401, "unauthorized");
    await requireSyncSession(request, syncPool(config));
    const action = await readSyncJson(request, 4096);
    const owner = createHash("sha256").update(origin.origin).update(token).digest("hex");
    return await relay(path.join(runtimeDir, "submissions", "remote-login.sock"), owner, action);
  } catch (error) { return syncError(error); }
}
