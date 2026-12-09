// @vitest-environment node
import { randomUUID, scryptSync } from "node:crypto";
import { mkdtemp, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Pool } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { isDailyLearningEntry, isDailyRunStalled, type DailyLearningEntry, type DailyLearningKind } from "@ophth-workbench/shared";
import { GET as getCatalog } from "../../app/api/sync/learning/route";
import { GET as getEntry } from "../../app/api/sync/learning/[id]/route";
import { createSyncSession, SYNC_COOKIE } from "./sync-auth";
import { closeSyncPool } from "./sync-database";
import { readDailyLearningCatalog } from "./daily-learning";
import { readRemoteSnapshot, writeRemoteSnapshot } from "./sync-snapshot";
import { saveLearningAsset, saveLearningMedia } from "../../../../../scripts/learning/media-store.mjs";
import { GET as getMedia } from "../../app/api/sync/learning/media/[key]/route";

vi.mock("server-only", () => ({}));

const origin = "http://127.0.0.1:3103";
const testDatabaseUrl = process.env.WORKBENCH_TEST_DATABASE_URL;
const schema = `workbench_daily_test_${randomUUID().replaceAll("-", "")}`;
const salt = "ad".repeat(16);
const encoded = `scrypt:${salt}:${scryptSync("test-daily-password", Buffer.from(salt, "hex"), 64).toString("hex")}`;

function request(id?: string, cookie?: string): Request {
  return new Request(`${origin}/api/sync/learning${id ? `/${id}` : ""}`, {
    headers: { host: "127.0.0.1:3103", origin, ...(cookie ? { cookie } : {}) },
  });
}

function context(id: string): { params: Promise<{ id: string }> } {
  return { params: Promise.resolve({ id }) };
}

function fixture(date: string, sequence = 1, kind: DailyLearningKind = "case"): DailyLearningEntry {
  const id = `daily-${kind}-${date}-${sequence.toString(16).padStart(12, "0")}`;
  const createdAt = `${date}T01:00:00.000Z`;
  return {
    id, date, kind, title: `合成公开教学条目 ${sequence}`, englishTitle: `Synthetic public teaching entry ${sequence}`,
    specialty: "retina", summary: "用于验证每日公开文献目录的合成摘要。", topicKey: "retina-test-topic", summaryEvidenceIds: ["evidence-1"],
    sections: Array.from({ length: 8 }, (_, index) => ({ key: `section-${index}`, title: `合成章节 ${index + 1}`, items: [{ text: "合成教学内容。", evidenceIds: ["evidence-1"] }] })),
    sources: Array.from({ length: kind === "case" ? 1 : 2 }, (_, index) => ({ id: `source-${index + 1}`, title: "Synthetic public teaching source", url: `https://example.org/teaching-${index + 1}`,
      doi: null, pmid: null, pmcid: null, publicationDate: "2020-01-01", accessedAt: date, license: "CC BY 4.0" })),
    evidence: [{ id: "evidence-1", sourceId: "source-1", locator: "Synthetic section 1", quote: "Synthetic public evidence for a database fixture." }],
    vocabulary: kind === "case" ? Array.from({ length: 5 }, (_, index) => ({ term: `Synthetic term ${index + 1}`, meaningZh: `合成释义 ${index + 1}` })) : [],
    quiz: kind === "lesson" ? Array.from({ length: 5 }, (_, index) => ({ id: `${id}:q${index + 1}`, prompt: `合成练习 ${index + 1}`, choices: ["选项一", "选项二", "选项三", "选项四"], correctChoiceIndex: 0, explanation: "合成解析。", evidenceIds: ["evidence-1"] })) : [],
    figures: [], createdAt, generation: { provider: "codex", model: "test-model", effort: "test", generatedAt: createdAt, version: 1 },
  };
}

describe("daily learning feature gate", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("returns an empty disabled catalog without requiring database configuration", async () => {
    vi.stubEnv("WORKBENCH_LEARNING_ENABLED", "0");
    vi.stubEnv("WORKBENCH_SYNC_ENABLED", "1");
    vi.stubEnv("WORKBENCH_DATABASE_URL", "");
    const response = await getCatalog(request());
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(await response.json()).toEqual({ configured: false, run: null, entries: [] });
    expect((await getEntry(request("disabled"), context("disabled"))).status).toBe(503);
  });

  it("does not claim configuration when daily learning is enabled without sync", async () => {
    vi.stubEnv("WORKBENCH_LEARNING_ENABLED", "1");
    vi.stubEnv("WORKBENCH_SYNC_ENABLED", "0");
    expect(await (await getCatalog(request())).json()).toEqual({ configured: false, run: null, entries: [] });
  });
});

describe.skipIf(!testDatabaseUrl)("daily learning PostgreSQL integration (set WORKBENCH_TEST_DATABASE_URL)", () => {
  let admin: Pool;
  let pool: Pool;
  let today: string;
  let cookie: string;

  beforeAll(async () => {
    admin = new Pool({ connectionString: testDatabaseUrl });
    await admin.query(`CREATE SCHEMA ${schema}`);
    const isolatedUrl = new URL(testDatabaseUrl!);
    isolatedUrl.searchParams.set("options", `-c search_path=${schema}`);
    pool = new Pool({ connectionString: isolatedUrl.toString() });
    for (const migration of ["001", "002"]) await pool.query(await readFile(new URL(`../../../../../services/sync/migrations/${migration}.sql`, import.meta.url), "utf8"));
    // Migration reruns preserve the already-created public-learning tables.
    await pool.query(await readFile(new URL("../../../../../services/sync/migrations/002.sql", import.meta.url), "utf8"));
    today = (await pool.query("SELECT (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Shanghai')::date::text AS date")).rows[0]!.date as string;
    vi.stubEnv("WORKBENCH_SYNC_ENABLED", "1");
    vi.stubEnv("WORKBENCH_LEARNING_ENABLED", "1");
    vi.stubEnv("WORKBENCH_DATABASE_URL", isolatedUrl.toString());
    vi.stubEnv("WORKBENCH_PASSWORD_HASH", encoded);
    vi.stubEnv("WORKBENCH_ALLOWED_ORIGINS", origin);
  });

  beforeEach(async () => {
    await pool.query("TRUNCATE workbench_daily_learning_runs, workbench_daily_learning_entries, workbench_sync_sessions");
    cookie = `${SYNC_COOKIE}=${await createSyncSession(pool)}`;
  });

  afterAll(async () => {
    vi.unstubAllEnvs();
    await closeSyncPool();
    await pool?.end();
    if (admin) {
      await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
      await admin.end();
    }
  });

  async function insert(entries: DailyLearningEntry[], sourceOverride?: string): Promise<void> {
    expect(entries.every(isDailyLearningEntry)).toBe(true);
    await pool.query(`INSERT INTO workbench_daily_learning_entries (id, kind, date, title, english_title, specialty, summary, topic_key, primary_source_key, payload, created_at)
      SELECT entry->>'id', entry->>'kind', (entry->>'date')::date, entry->>'title', entry->>'englishTitle', entry->>'specialty', entry->>'summary', entry->>'topicKey', COALESCE($2, entry->>'id'), entry, (entry->>'createdAt')::timestamptz
      FROM jsonb_array_elements($1::jsonb) AS entry`, [JSON.stringify(entries), sourceOverride ?? null]);
  }

  it("requires the existing authenticated same-origin session for catalog and detail", async () => {
    expect((await getCatalog(request())).status).toBe(401);
    const item = fixture(today);
    expect((await getEntry(request(item.id), context(item.id))).status).toBe(401);
    const crossOrigin = request(undefined, cookie);
    crossOrigin.headers.set("origin", "https://untrusted.example");
    expect((await getCatalog(crossOrigin)).status).toBe(403);
    expect(await (await getCatalog(request(undefined, cookie))).json()).toEqual({ configured: true, run: null, entries: [], schedule: {
      intervalDays: 1, anchorDate: "1970-01-01", issueDate: today, nextUpdateDate: new Date(Date.parse(today) + 86_400_000).toISOString().slice(0, 10),
    } });
  });

  it("serves two same-day cases and a lesson with validated details and compact summaries", async () => {
    const entries = [fixture(today, 1), fixture(today, 2), fixture(today, 3, "lesson")];
    await insert(entries);
    await pool.query("INSERT INTO workbench_daily_learning_runs (run_date, status, finished_at, case_count, lesson_count) VALUES ($1, 'completed', now(), 2, 1)", [today]);
    const response = await getCatalog(request(undefined, cookie));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    const catalog = await response.json();
    expect(catalog.entries).toHaveLength(3);
    expect(catalog.entries[0].vocabulary).toHaveLength(5);
    expect(catalog.entries[0]).not.toHaveProperty("evidence");
    expect(catalog.run).toMatchObject({ date: today, status: "completed", caseCount: 2, lessonCount: 1, message: null });
    expect(await (await getEntry(request(entries[0]!.id, cookie), context(entries[0]!.id))).json()).toEqual(entries[0]);
  });

  it("keeps the daily catalog when a browser uploads an empty personal snapshot", async () => {
    const entry = fixture(today);
    await insert([entry]);
    const state = await readRemoteSnapshot(pool);
    await writeRemoteSnapshot(pool, { serverId: state.serverId, expectedRevision: state.revision, mutationId: randomUUID(),
      snapshot: { version: 1, inboxItems: [], projects: [], reminders: [], wardEncounters: [], calendarEvents: [], readingRecords: [], personalEntries: [], auditEvents: [] } });
    expect((await readDailyLearningCatalog(pool)).entries.map((item) => item.id)).toEqual([entry.id]);
  });

  it("serves licensed local images and a two-day preview without rewriting the stored learning payload", async () => {
    const entry = fixture(today, 501, "lesson");
    entry.sections[0] = { key: "treatment", title: "治疗", items: [
      { text: "合成处理第一项。", evidenceIds: ["evidence-1"] },
      { text: "合成处理第二项。", evidenceIds: ["evidence-1"] },
      { text: "合成完整最后一项。", evidenceIds: ["evidence-1"] },
    ] };
    await insert([entry]);
    const runtimeDir = await mkdtemp(path.join(os.tmpdir(), "workbench-api-media-"));
    vi.stubEnv("WORKBENCH_RUNTIME_DIR", runtimeDir);
    vi.stubEnv("WORKBENCH_LEARNING_INTERVAL_DAYS", "2");
    vi.stubEnv("WORKBENCH_LEARNING_CYCLE_ANCHOR", today);
    const bytes = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]);
    const key = await saveLearningAsset(runtimeDir, bytes);
    const figure = { id: "synthetic-figure", sourceId: "source-1", figureNumber: "Synthetic Figure 1", caption: "Synthetic teaching diagram", url: "https://example.org/teaching-1#fig1", credit: "Synthetic Test Authors", license: "CC BY 4.0", assetKey: key };
    await saveLearningMedia(runtimeDir, entry.id, [figure]);
    const catalog = await (await getCatalog(request(undefined, cookie))).json();
    expect(catalog.schedule).toMatchObject({ intervalDays: 2, issueDate: today });
    expect(catalog.entries[0].preview.figures).toEqual([figure]);
    expect(catalog.entries[0].preview.sections[0]).toMatchObject({ key: "treatment", text: "合成处理第一项。", items: ["合成处理第一项。", "合成处理第二项。", "合成完整最后一项。"] });
    const detail = await (await getEntry(request(entry.id, cookie), context(entry.id))).json();
    expect(detail.figures).toEqual([figure]);
    expect((await pool.query("SELECT payload FROM workbench_daily_learning_entries WHERE id=$1", [entry.id])).rows[0]?.payload).toEqual(entry);
    const imageRequest = new Request(`${origin}/api/sync/learning/media/${key}`, { headers: { host: new URL(origin).host, origin, cookie } });
    const image = await getMedia(imageRequest, { params: Promise.resolve({ key }) });
    expect(image.status).toBe(200);
    expect(image.headers.get("content-type")).toBe("image/png");
    expect(Buffer.from(await image.arrayBuffer())).toEqual(bytes);
    expect((await getMedia(new Request(imageRequest.url, { headers: { host: new URL(origin).host, origin } }), { params: Promise.resolve({ key }) })).status).toBe(401);
  });

  it("exposes missed heartbeats without inventing completion or changing the worker state", async () => {
    const entry = fixture(today);
    await insert([entry]);
    await pool.query("INSERT INTO workbench_daily_learning_runs (run_date, status, started_at, heartbeat_at, case_count) VALUES ($1, 'running', now() - interval '10 minutes', now() - interval '6 minutes', 1)", [today]);
    const catalog = await readDailyLearningCatalog(pool);
    expect(catalog.entries.map((item) => item.id)).toEqual([entry.id]);
    expect(catalog.run).toMatchObject({ status: "running", finishedAt: null, caseCount: 1, lessonCount: 0 });
    expect(isDailyRunStalled(catalog.run)).toBe(true);
    expect((await pool.query("SELECT status, finished_at FROM workbench_daily_learning_runs")).rows[0]).toEqual({ status: "running", finished_at: null });
    await pool.query("UPDATE workbench_daily_learning_runs SET heartbeat_at = now()");
    expect(isDailyRunStalled((await readDailyLearningCatalog(pool)).run)).toBe(false);
  });

  it("bounds the listing to 90 Shanghai dates and 300 entries without deleting history", async () => {
    const dates = (await pool.query("SELECT ((CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Shanghai')::date - 89)::text AS boundary, ((CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Shanghai')::date - 90)::text AS old, ((CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Shanghai')::date + 1)::text AS future")).rows[0]!;
    const boundary = fixture(dates.boundary as string, 901);
    const old = fixture(dates.old as string, 902);
    await insert([boundary, old, fixture(dates.future as string, 903)]);
    expect((await readDailyLearningCatalog(pool)).entries.map((item) => item.id)).toEqual([boundary.id]);
    await insert(Array.from({ length: 301 }, (_, index) => fixture(today, index + 1)));
    expect((await readDailyLearningCatalog(pool)).entries).toHaveLength(300);
    expect((await pool.query("SELECT count(*)::int AS count FROM workbench_daily_learning_entries")).rows[0]?.count).toBe(304);
    expect((await getEntry(request(old.id, cookie), context(old.id))).status).toBe(200);
  });

  it("rejects malformed IDs, index/payload mismatches and invalid evidence references", async () => {
    const entry = fixture(today);
    await insert([entry]);
    expect((await getEntry(request(undefined, cookie), context("../../workbench_sync_state"))).status).toBe(404);
    expect((await getEntry(request(entry.id, cookie), context(fixture(today, 9).id))).status).toBe(404);
    await pool.query("UPDATE workbench_daily_learning_entries SET title = 'Mismatched synthetic title' WHERE id = $1", [entry.id]);
    expect((await getEntry(request(entry.id, cookie), context(entry.id))).status).toBe(503);
    await pool.query("UPDATE workbench_daily_learning_entries SET title = $2, payload = jsonb_set(payload, '{summaryEvidenceIds}', '[\"missing-evidence\"]'::jsonb) WHERE id = $1", [entry.id, entry.title]);
    const response = await getEntry(request(entry.id, cookie), context(entry.id));
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "unavailable" });
  });

  it("returns a generic unavailable response when the migration has not been installed", async () => {
    await pool.query("ALTER TABLE workbench_daily_learning_runs RENAME TO workbench_daily_learning_runs_unavailable_test");
    try {
      const response = await getCatalog(request(undefined, cookie));
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ error: "unavailable" });
    } finally {
      await pool.query("ALTER TABLE workbench_daily_learning_runs_unavailable_test RENAME TO workbench_daily_learning_runs");
    }
  });

  it("enforces case source uniqueness and safe operational status without leaking SQL errors", async () => {
    await insert([fixture(today, 1)], "test-same-public-source");
    await expect(insert([fixture(today, 2)], "test-same-public-source")).rejects.toThrow();
    expect((await readDailyLearningCatalog(pool)).entries).toHaveLength(1);
    await expect(pool.query("INSERT INTO workbench_daily_learning_runs (run_date, status, finished_at, message) VALUES ($1, 'failed', now(), $2)", [today, "raw error text must not enter a status"])).rejects.toThrow();
    await pool.query("INSERT INTO workbench_daily_learning_runs (run_date, status, finished_at, message) VALUES ($1, 'failed', now(), 'source_unavailable')", [today]);
    expect((await readDailyLearningCatalog(pool)).run?.message).toBe("source_unavailable");
  });
});
