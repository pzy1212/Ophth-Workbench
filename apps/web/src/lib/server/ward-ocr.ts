import "server-only";
import { spawn } from "node:child_process";
import { constants, existsSync } from "node:fs";
import { mkdir, open } from "node:fs/promises";
import path from "node:path";
import { SyncHttpError } from "./sync-config";
import { isWardRecognition, type WardRecognition } from "@/app/ward/ward-import";

export type WardRecognitionProvider = "local" | "codex";
export function wardRecognitionAudit(provider: WardRecognitionProvider, status: "started" | "success" | "failed" | "cancelled", rowCount: number) {
  return { at: new Date().toISOString(), event: "ward.recognize", provider, status, rowCount };
}
async function audit(runtime: string, provider: WardRecognitionProvider, status: "started" | "success" | "failed" | "cancelled", rowCount: number) {
  await mkdir(path.join(runtime, "ward-recognition"), { recursive: true, mode: 0o700 });
  const file = await open(path.join(runtime, "ward-recognition/audit.jsonl"), constants.O_WRONLY | constants.O_APPEND | constants.O_CREAT | constants.O_NOFOLLOW, 0o600);
  try { await file.chmod(0o600); await file.writeFile(`${JSON.stringify(wardRecognitionAudit(provider, status, rowCount))}\n`); }
  finally { await file.close(); }
}
let busy = false;
export async function recognizeWardImage(bytes: Buffer, { provider = "local", signal }: { provider?: WardRecognitionProvider; signal?: AbortSignal } = {}): Promise<WardRecognition> {
  const runtime = process.env.WORKBENCH_RUNTIME_DIR;
  if (!runtime) throw new SyncHttpError(503, provider === "codex" ? "codex_unavailable" : "ocr_unavailable");
  const command = provider === "codex" ? process.execPath : path.join(runtime, "ward-ocr/bin/python");
  const relative = `scripts/ward/${provider === "codex" ? "codex-recognize.mjs" : "recognize.py"}`;
  const script = [path.join(process.cwd(), relative), path.resolve(process.cwd(), "../..", relative)].find(existsSync);
  if (!existsSync(command) || !script) throw new SyncHttpError(503, provider === "codex" ? "codex_unavailable" : "ocr_unavailable");
  if (busy) throw new SyncHttpError(429, "ocr_busy");
  if (signal?.aborted) throw new SyncHttpError(499, "recognition_cancelled");
  busy = true;
  let status: "success" | "failed" | "cancelled" = "failed";
  let rowCount = 0;
  try {
    // Only event metadata is written; the table and all decoded fields remain transient.
    await audit(runtime, provider, "started", 0);
    const result = await new Promise<WardRecognition>((resolve, reject) => {
      const child = spawn(command, [script], { stdio: ["pipe", "pipe", "pipe"], env: { ...process.env, OMP_NUM_THREADS: "2", PYTHONNOUSERSITE: "1" } });
      let output = Buffer.alloc(0);
      let failed = false;
      let killTimer: ReturnType<typeof setTimeout> | undefined;
      const stop = () => {
        child.kill(provider === "codex" ? "SIGTERM" : "SIGKILL");
        killTimer ??= setTimeout(() => child.kill("SIGKILL"), 5000);
      };
      const timer = setTimeout(() => { failed = true; stop(); }, provider === "codex" ? 250000 : 120000);
      signal?.addEventListener("abort", stop, { once: true });
      child.stdout.on("data", (chunk: Buffer) => { output = Buffer.concat([output, chunk]); if (output.length > 512 * 1024) { failed = true; stop(); } });
      child.stderr.on("data", () => { /* Never forward or store CLI/library output. */ });
      child.stdin.on("error", () => {});
      child.on("error", () => { failed = true; });
      child.on("close", (code) => {
        clearTimeout(timer); clearTimeout(killTimer); signal?.removeEventListener("abort", stop);
        if (signal?.aborted) { reject(new SyncHttpError(499, "recognition_cancelled")); return; }
        try {
          const value: unknown = JSON.parse(output.toString("utf8"));
          if (!failed && code === 0 && isWardRecognition(value)) { resolve(value); return; }
          const error = value && typeof value === "object" && "error" in value ? value.error : null;
          if (provider === "codex" && typeof error === "string" && ["provider_auth_required", "provider_budget_exhausted", "provider_timeout", "codex_unavailable"].includes(error)) {
            reject(new SyncHttpError(503, error)); return;
          }
        } catch { /* A malformed response has no patient-facing details. */ }
        reject(new SyncHttpError(422, "recognition_failed"));
      });
      if (signal?.aborted) stop();
      child.stdin.end(bytes);
    });
    status = "success"; rowCount = result.rows.length;
    return result;
  } finally {
    if (signal?.aborted) status = "cancelled";
    try { await audit(runtime, provider, status, rowCount); }
    finally { busy = false; }
  }
}
