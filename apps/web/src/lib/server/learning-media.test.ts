// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));

const mocks = vi.hoisted(() => ({ auth: vi.fn(), read: vi.fn(), validate: vi.fn() }));
vi.mock("../../../../../scripts/learning/media-store.mjs", () => ({ isAssetKey: (value: string) => /^[a-f0-9]{64}$/.test(value), readLearningAsset: mocks.read }));
vi.mock("@/lib/server/sync-auth", () => ({ requireSyncSession: mocks.auth }));
vi.mock("@/lib/server/sync-database", () => ({ syncPool: () => ({}) }));
vi.mock("@/lib/server/sync-http", async (original) => ({ ...await original<typeof import("./sync-http")>(), validateSyncRequest: mocks.validate }));

import { GET } from "@/app/api/sync/learning/media/[key]/route";
import { SyncHttpError } from "./sync-config";

const key = "a".repeat(64);
const request = () => new Request(`http://127.0.0.1:3010/api/sync/learning/media/${key}`);
beforeEach(() => {
  vi.stubEnv("WORKBENCH_SYNC_ENABLED", "1");
  vi.stubEnv("WORKBENCH_LOCAL_ACCESS", "1");
  vi.stubEnv("WORKBENCH_DATABASE_URL", "postgresql://test@127.0.0.1:5432/synthetic");
  vi.stubEnv("WORKBENCH_ALLOWED_ORIGINS", "http://127.0.0.1:3010");
  vi.stubEnv("WORKBENCH_RUNTIME_DIR", "/tmp/synthetic-media");
  mocks.auth.mockReset().mockResolvedValue(undefined);
  mocks.read.mockReset().mockResolvedValue({ bytes: Buffer.from([137, 80, 78, 71]), contentType: "image/png" });
});
afterEach(() => vi.unstubAllEnvs());
it("requires the private service session before reading an image and returns private raster content", async () => {
  const response = await GET(request(), { params: Promise.resolve({ key }) });
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toBe("image/png");
  expect(response.headers.get("cache-control")).toContain("no-store");
  expect(response.headers.get("x-content-type-options")).toBe("nosniff");
  expect(mocks.auth).toHaveBeenCalledOnce();
  expect(mocks.read).toHaveBeenCalledWith("/tmp/synthetic-media", key);
});
it("never reads cached files when unauthorized or given a path instead of an asset key", async () => {
  mocks.auth.mockRejectedValueOnce(new SyncHttpError(401, "unauthorized"));
  expect((await GET(request(), { params: Promise.resolve({ key }) })).status).toBe(401);
  expect(mocks.read).not.toHaveBeenCalled();
  expect((await GET(request(), { params: Promise.resolve({ key: "../../workbench.env" }) })).status).toBe(404);
  expect(mocks.read).not.toHaveBeenCalled();
});
