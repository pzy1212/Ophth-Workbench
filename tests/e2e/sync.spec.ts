import { expect, test as base, devices, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";

import type { PersistedState } from "../../apps/web/src/lib/snapshot-schema";
import type { RemoteSnapshot } from "../../apps/web/src/lib/sync-contract";

// Real-server tests are opt-in and only reset a separately named, loopback test
// database. The server's identity is checked before any UI upload is allowed.
const enabled = process.env.WORKBENCH_SYNC_E2E === "1";
const storageKey = "ophth-workbench:v1";
const test = base.extend<{ peer: Page }>({
  peer: async ({ browser, baseURL }, use) => {
    const context = await browser.newContext({ ...devices["Pixel 5"], baseURL, timezoneId: "Asia/Shanghai" });
    try { await use(await context.newPage()); }
    finally { await context.close(); }
  },
});

type TestDatabase = {
  connect(): Promise<void>;
  query(sql: string, values?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
  end(): Promise<void>;
};
let database: TestDatabase;
let expectedServerId: string;

function snapshot(content: string): PersistedState {
  return {
    version: 1, projects: [], reminders: [], wardEncounters: [], calendarEvents: [],
    readingRecords: [], personalEntries: [], auditEvents: [],
    inboxItems: [{
      id: "inbox-synthetic-sync-seed", kind: "todo", status: "unprocessed", content,
      capturedAt: "2026-09-16T08:00:00+08:00", sourceContext: "synthetic-sync-e2e",
      externalIdentifier: null, filedToEntityId: null,
    }],
  };
}

const syncRegion = (page: Page) => page.getByRole("region", { name: "本机保存与备份", exact: true });
const contents = (state: PersistedState) => state.inboxItems.map((item) => item.content);

async function localSnapshot(page: Page): Promise<PersistedState> {
  return page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), storageKey);
}

async function remoteSnapshot(page: Page): Promise<RemoteSnapshot> {
  return page.evaluate(async () => {
    const response = await fetch("/api/sync/snapshot", { cache: "no-store" });
    if (!response.ok) throw new Error(`Synthetic sync read failed (${response.status})`);
    return response.json();
  });
}

async function serverState(): Promise<{ revision: number; snapshot: PersistedState | null }> {
  const result = await database.query("SELECT revision, snapshot FROM workbench_sync_state WHERE singleton = true");
  return { revision: Number(result.rows[0]!.revision), snapshot: result.rows[0]!.snapshot as PersistedState | null };
}

async function seed(page: Page, content: string) {
  await page.addInitScript(({ key, data }) => {
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(data));
  }, { key: storageKey, data: snapshot(content) });
  await page.goto("/settings");
}

async function chooseRemote(page: Page) {
  const region = syncRegion(page);
  await region.getByRole("button", { name: "使用已保存记录", exact: true }).click();
  await region.getByRole("button", { name: "确认使用已保存记录", exact: true }).click();
  await expect(region.getByText("已保存", { exact: true })).toBeVisible();
}

async function connectPair(page: Page, peer: Page) {
  const initial = "合成同步：第一端原有记录";
  const peerOnly = "合成同步：第二端尚未关联的记录";
  const emptyRemote = await page.request.get("/api/sync/snapshot");
  const empty = await emptyRemote.json() as RemoteSnapshot;
  expect(empty.serverId).toBe(expectedServerId);
  expect(empty.revision).toBe(0);
  expect(empty.snapshot).toBeNull();
  await seed(page, initial);
  const region = syncRegion(page);
  await expect(region.getByText("已保存", { exact: true })).toBeVisible();
  await expect(region.getByLabel("服务密码", { exact: true })).toHaveCount(0);
  expect((await remoteSnapshot(page)).serverId).toBe(expectedServerId);
  expect(contents((await serverState()).snapshot!)).toEqual([initial]);

  await seed(peer, peerOnly);
  await expect(syncRegion(peer).getByText("选择记录", { exact: true })).toBeVisible();
  expect(contents(await localSnapshot(peer))).toEqual([peerOnly]);
  await syncRegion(peer).getByRole("button", { name: "使用已保存记录", exact: true }).click();
  expect(contents(await localSnapshot(peer))).toEqual([peerOnly]);
  await syncRegion(peer).getByRole("button", { name: "确认使用已保存记录", exact: true }).click();
  await expect(syncRegion(peer).getByText("已保存", { exact: true })).toBeVisible();
  expect(contents(await localSnapshot(peer))).toEqual([initial]);
}

async function addInbox(page: Page, content: string) {
  await page.getByRole("button", { name: "新增记录", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "新增记录", exact: true });
  await dialog.getByRole("textbox", { name: "内容", exact: true }).fill(content);
  await dialog.getByRole("button", { name: "保存到待整理", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("heading", { name: content, exact: true })).toBeVisible();
}

async function downloadSnapshot(page: Page, name: string): Promise<PersistedState> {
  const pending = page.waitForEvent("download");
  await syncRegion(page).getByRole("button", { name, exact: true }).click();
  const stream = await (await pending).createReadStream();
  if (!stream) throw new Error("Synthetic sync download did not produce a stream");
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk));
  return JSON.parse(Buffer.concat(chunks).toString("utf8")) as PersistedState;
}

async function observeAutomaticCheck(page: Page) {
  await page.waitForResponse((response) => response.url().endsWith("/api/sync/snapshot") && response.request().method() === "GET", { timeout: 15_000 });
  await expect(syncRegion(page).getByText("选择记录", { exact: true })).toBeVisible();
}

async function captureSync(page: Page, state: string, widths: number[]) {
  for (const width of widths) {
    await page.setViewportSize({ width, height: 1000 });
    await syncRegion(page).scrollIntoViewIfNeeded();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
    await page.screenshot({ path: `../../docs/screenshots/sync/${state}-${width}.png` });
  }
}

test.describe("真实私人 PostgreSQL 同步", () => {
  test.describe.configure({ mode: "serial" });
  test.skip(!enabled, "Requires WORKBENCH_SYNC_E2E=1 and an isolated synthetic E2E server/database");
  test.setTimeout(120_000);

  test.beforeAll(async () => {
    const connectionString = process.env.WORKBENCH_E2E_DATABASE_URL;
    if (!connectionString) throw new Error("Real sync E2E requires its explicit isolated database URL");
    const url = new URL(connectionString);
    if (!["postgres:", "postgresql:"].includes(url.protocol) || !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) ||
      !/^workbench_e2e_[a-z0-9_]+$/.test(decodeURIComponent(url.pathname.slice(1)))) {
      throw new Error("Refusing to reset a database outside loopback workbench_e2e_* scope");
    }
    const appRequire = createRequire(path.resolve(__dirname, "../../apps/web/package.json"));
    const { Client } = appRequire("pg") as { Client: new (options: { connectionString: string }) => TestDatabase };
    database = new Client({ connectionString });
    await database.connect();
    await database.query(await readFile(path.resolve(__dirname, "../../services/sync/migrations/001.sql"), "utf8"));
  });

  test.beforeEach(async () => {
    await database.query(`BEGIN;
      TRUNCATE workbench_sync_state, workbench_sync_versions, workbench_sync_mutations, workbench_sync_sessions, workbench_sync_audit, workbench_backup_status RESTART IDENTITY;
      INSERT INTO workbench_sync_state (singleton, server_id) VALUES (true, gen_random_uuid());
      INSERT INTO workbench_backup_status (singleton) VALUES (true);
      COMMIT;`);
    expectedServerId = String((await database.query("SELECT server_id FROM workbench_sync_state WHERE singleton = true")).rows[0]!.server_id);
  });

  test.afterAll(async () => { await database?.end(); });

  test("本机免登录保存，另一浏览器确认冲突后同步，离线编辑在重连后保留", { tag: "@desktop" }, async ({ page, peer }) => {
    await connectPair(page, peer);
    await captureSync(page, "connected", [1440]);
    await captureSync(peer, "connected", [390, 320]);
    await Promise.all([page.goto("/inbox"), peer.goto("/inbox")]);
    const onlineEdit = "合成同步：第一端新增后自动到达手机";
    await addInbox(page, onlineEdit);
    await expect(peer.getByRole("heading", { name: onlineEdit, exact: true })).toBeVisible({ timeout: 20_000 });

    await page.context().setOffline(true);
    const offlineEdit = "合成同步：断网期间已保存在本机的记录";
    await addInbox(page, offlineEdit);
    expect(contents(await localSnapshot(page))).toContain(offlineEdit);
    expect(contents((await serverState()).snapshot!)).not.toContain(offlineEdit);
    await page.context().setOffline(false);
    await expect(peer.getByRole("heading", { name: offlineEdit, exact: true })).toBeVisible({ timeout: 20_000 });
    await page.reload();
    await expect(page.getByRole("heading", { name: offlineEdit, exact: true })).toBeVisible();
    expect(contents((await serverState()).snapshot!)).toContain(offlineEdit);
  });

  test("两端分别修改触发版本冲突，下载双份并明确确认后才替换服务器", { tag: "@desktop" }, async ({ page, peer }) => {
    await connectPair(page, peer);
    await Promise.all([page.goto("/inbox"), peer.goto("/inbox")]);
    await Promise.all([page.context().setOffline(true), peer.context().setOffline(true)]);
    const firstEdit = "合成冲突 A：服务器将保存的版本";
    const secondEdit = "合成冲突 B：手机保留的本机版本";
    await addInbox(page, firstEdit);
    await addInbox(peer, secondEdit);
    await page.context().setOffline(false);
    await expect.poll(async () => contents((await serverState()).snapshot!), { timeout: 20_000 }).toContain(firstEdit);
    await peer.context().setOffline(false);
    await peer.goto("/settings");
    const region = syncRegion(peer);
    await expect(region.getByText("选择记录", { exact: true })).toBeVisible();
    expect(contents(await localSnapshot(peer))).toContain(secondEdit);
    expect(contents((await serverState()).snapshot!)).not.toContain(secondEdit);
    const localExport = await downloadSnapshot(peer, "下载当前页面记录");
    const remoteExport = await downloadSnapshot(peer, "下载已保存记录");
    expect(contents(localExport)).toContain(secondEdit);
    expect(contents(localExport)).not.toContain(firstEdit);
    expect(contents(remoteExport)).toContain(firstEdit);
    expect(contents(remoteExport)).not.toContain(secondEdit);
    expect(localExport.syncBinding).toBeUndefined();
    expect(remoteExport.syncBinding).toBeUndefined();
    await captureSync(peer, "conflict", [1440, 390, 320]);
    await region.getByRole("button", { name: "使用已保存记录", exact: true }).click();
    await region.getByRole("region", { name: "确认载入已保存记录", exact: true }).getByRole("button", { name: "取消", exact: true }).press("Enter");
    expect(contents(await localSnapshot(peer))).toContain(secondEdit);
    await region.getByRole("button", { name: "保留当前页面记录", exact: true }).click();
    const confirmation = region.getByRole("region", { name: "确认替换已保存记录", exact: true });
    await expect(confirmation).toBeVisible();
    expect(contents((await serverState()).snapshot!)).toContain(firstEdit);
    await confirmation.getByRole("button", { name: "确认保留当前页面记录", exact: true }).click();
    await expect(region.getByText("已保存", { exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: secondEdit, exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole("heading", { name: firstEdit, exact: true })).toHaveCount(0);
    expect(contents((await serverState()).snapshot!)).toContain(secondEdit);
  });

  test("本机重置和导入不覆盖已保存记录，清除登录会话后仍自动保存", { tag: "@desktop" }, async ({ page, peer }) => {
    await connectPair(page, peer);
    const baseline = await serverState();
    const boundSnapshot = await localSnapshot(page);
    await page.getByRole("button", { name: "清空本地数据", exact: true }).click();
    await page.getByRole("button", { name: "确认重置本地数据", exact: true }).click();
    await observeAutomaticCheck(page);
    const resetSnapshot = await downloadSnapshot(page, "下载当前页面记录");
    expect(contents(resetSnapshot)).not.toContain(contents(baseline.snapshot!)[0]);
    expect(await page.evaluate((key) => localStorage.getItem(key), storageKey)).toBeNull();
    expect(await serverState()).toEqual(baseline);

    const importedTitle = "合成导入：需要另行选择同步的数据";
    const imported = { ...snapshot(importedTitle), syncBinding: boundSnapshot.syncBinding };
    const choosing = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "选择 JSON 快照", exact: true }).click();
    await (await choosing).setFiles({ name: "synthetic-sync-import.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(imported)) });
    await page.getByRole("button", { name: "确认替换并导入", exact: true }).click();
    await observeAutomaticCheck(page);
    expect(contents(await localSnapshot(page))).toEqual([importedTitle]);
    expect((await localSnapshot(page)).syncBinding).toBeUndefined();
    expect(await serverState()).toEqual(baseline);
    await chooseRemote(page);
    expect(contents(await localSnapshot(page))).toEqual(contents(baseline.snapshot!));

    await page.goto("/inbox");
    await page.context().setOffline(true);
    const pendingTitle = "合成会话清理：本机仍然自动保存";
    await addInbox(page, pendingTitle);
    await page.context().clearCookies();
    await database.query("TRUNCATE workbench_sync_sessions");
    await page.context().setOffline(false);
    await page.goto("/settings");
    await expect(syncRegion(page).getByText("已保存", { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(syncRegion(page).getByLabel("服务密码", { exact: true })).toHaveCount(0);
    await peer.goto("/inbox");
    await expect(peer.getByRole("heading", { name: pendingTitle, exact: true })).toBeVisible({ timeout: 20_000 });
    expect(contents((await serverState()).snapshot!)).toContain(pendingTitle);
  });
});
