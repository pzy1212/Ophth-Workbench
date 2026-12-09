// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({ auth: vi.fn(), recognize: vi.fn() }));
vi.mock("@/lib/server/sync-auth", () => ({ requireSyncSession: mocks.auth }));
vi.mock("@/lib/server/sync-database", () => ({ syncPool: () => ({}) }));
vi.mock("@/lib/server/ward-ocr", () => ({ recognizeWardImage: mocks.recognize }));
import { POST } from "@/app/api/sync/ward/recognize/route";
import { SyncHttpError } from "./sync-config";

const image = "data:image/png;base64,iVBORw==";
function request(body: unknown = { image }, extra: Record<string, string> = {}) {
  return new Request("http://127.0.0.1:3010/api/sync/ward/recognize", { method: "POST", headers: { host: "127.0.0.1:3010", origin: "http://127.0.0.1:3010", "content-type": "application/json", ...extra }, body: JSON.stringify(body) });
}
beforeEach(() => {
  vi.stubEnv("WORKBENCH_SYNC_ENABLED", "1"); vi.stubEnv("WORKBENCH_LOCAL_ACCESS", "1");
  vi.stubEnv("WORKBENCH_DATABASE_URL", "postgresql://test@127.0.0.1:5432/synthetic");
  vi.stubEnv("WORKBENCH_ALLOWED_ORIGINS", "http://127.0.0.1:3010"); vi.stubEnv("WORKBENCH_RUNTIME_DIR", "/tmp/synthetic-ward");
  mocks.auth.mockReset().mockResolvedValue(undefined);
  mocks.recognize.mockReset().mockResolvedValue({ date: "2026-10-22", rows: [{ patientName: "模拟患者甲", primaryDiagnosis: "合成诊断", supervisingProfessor: "模拟教授甲" }] });
});
afterEach(() => vi.unstubAllEnvs());
it("runs local recognition after the existing session check without caching the table", async () => {
  const response = await POST(request());
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toContain("no-store, private");
  expect(mocks.auth).toHaveBeenCalledOnce(); expect(mocks.recognize).toHaveBeenCalledWith(Buffer.from("iVBORw==", "base64"), expect.objectContaining({ provider: "local", signal: expect.any(AbortSignal) }));
  expect((await response.json()).rows).toHaveLength(1);
});
it("does not invoke OCR for missing sessions, foreign origins or invalid images", async () => {
  mocks.auth.mockRejectedValueOnce(new SyncHttpError(401, "unauthorized"));
  expect((await POST(request())).status).toBe(401);
  expect((await POST(request(undefined, { origin: "https://example.invalid" }))).status).toBe(403);
  expect((await POST(request({ image: "file:///private/table.png" }))).status).toBe(400);
  expect((await POST(request(undefined, { "content-length": String(13 * 1024 * 1024) }))).status).toBe(413);
  expect(mocks.recognize).not.toHaveBeenCalled();
});
it("returns a short operational error without forwarding subprocess details", async () => {
  mocks.recognize.mockRejectedValueOnce(new Error("synthetic subprocess internal detail"));
  const response = await POST(request());
  expect(response.status).toBe(503); expect(await response.json()).toEqual({ error: "unavailable" });
});

it("calls Codex only for an explicit provider selection and rejects unknown providers", async () => {
  expect((await POST(request({ image, provider: "codex" }))).status).toBe(200);
  expect(mocks.recognize).toHaveBeenLastCalledWith(Buffer.from("iVBORw==", "base64"), expect.objectContaining({ provider: "codex" }));
  mocks.recognize.mockClear();
  expect((await POST(request({ image, provider: "automatic" }))).status).toBe(400);
  expect((await POST(request({ image, provider: null }))).status).toBe(400);
  expect(mocks.recognize).not.toHaveBeenCalled();
});
it("keeps account errors short and does not retry or automatically switch providers", async () => {
  mocks.recognize.mockRejectedValueOnce(new SyncHttpError(503, "provider_auth_required"));
  const response = await POST(request({ image, provider: "codex" }));
  expect(await response.json()).toEqual({ error: "provider_auth_required" });
  expect(mocks.recognize).toHaveBeenCalledOnce();
});
