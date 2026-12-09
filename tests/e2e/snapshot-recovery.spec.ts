import { expect, test, type Page } from "@playwright/test";
import { calendarEvents, inboxItems, projects, wardEncounters } from "@ophth-workbench/shared";

const storageKey = "ophth-workbench:v1";
const syntheticReminderTitle = "合成 E2E：恢复快照事项";
const snapshot = {
  version: 1,
  inboxItems: inboxItems.slice(0, 2),
  projects: projects.slice(0, 1),
  reminders: [{
    id: "reminder-synthetic-snapshot-e2e",
    title: syntheticReminderTitle,
    createdAt: "2026-09-01T08:00:00+08:00",
    dueAt: null,
    location: null,
    completedAt: null,
  }],
  wardEncounters: wardEncounters.slice(0, 1),
  calendarEvents: calendarEvents.slice(0, 2),
  auditEvents: [],
};

async function initializeSnapshot(page: Page, rawSnapshot = JSON.stringify(snapshot)) {
  await page.addInitScript(({ key, raw }) => {
    if (window.sessionStorage.getItem("synthetic-snapshot-initialized")) return;
    window.localStorage.setItem(key, raw);
    window.sessionStorage.setItem("synthetic-snapshot-initialized", "true");
  }, { key: storageKey, raw: rawSnapshot });
}

async function chooseSnapshot(page: Page, text: string) {
  const trigger = page.getByRole("button", { name: "选择 JSON 快照", exact: true });
  await expect(trigger).toBeVisible();
  await expect(trigger).toBeEnabled();
  const choosing = page.waitForEvent("filechooser");
  await trigger.click();
  const chooser = await choosing;
  await chooser.setFiles({
    name: "SYNTHETIC-PRIVATE-FILENAME.json",
    mimeType: "application/json",
    buffer: Buffer.from(text),
  });
}

async function readDownload(page: Page, buttonName: string) {
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: buttonName, exact: true }).click();
  const download = await downloadPromise;
  const stream = await download.createReadStream();
  if (!stream) throw new Error("Download did not produce a stream");
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk));
  return { text: Buffer.concat(chunks).toString("utf-8"), name: download.suggestedFilename() };
}

function trackSnapshotTransfers(page: Page) {
  const violations: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (["http:", "https:"].includes(url.protocol) && !["127.0.0.1", "localhost"].includes(url.hostname)) {
      violations.push("external request");
    }
    const body = request.postData() ?? "";
    if (body.includes(syntheticReminderTitle) || body.includes("SYNTHETIC-PRIVATE-FILENAME")) {
      violations.push("snapshot data in request");
    }
  });
  page.on("websocket", (socket) => {
    const url = new URL(socket.url());
    if (!["127.0.0.1", "localhost"].includes(url.hostname)) violations.push("external socket");
  });
  return violations;
}

async function expectNoOverflow(page: Page) {
  const dimensions = await page.evaluate(() => ({
    content: Math.max(document.body.scrollWidth, document.documentElement.scrollWidth),
    viewport: document.documentElement.clientWidth,
  }));
  expect(dimensions.content).toBeLessThanOrEqual(dimensions.viewport + 1);
}

test("快照可本地导出、核对、取消并恢复，刷新后记录保留", { tag: ["@desktop", "@mobile"] }, async ({ page }) => {
  const transfers = trackSnapshotTransfers(page);
  await initializeSnapshot(page);
  await page.goto("/settings");
  const exported = await readDownload(page, "导出 JSON 快照");
  expect(exported.name).toMatch(/^ophth-workbench-snapshot-\d{4}-\d{2}-\d{2}\.json$/);
  expect(JSON.parse(exported.text)).toMatchObject(snapshot);

  await page.getByRole("button", { name: "清空本地数据", exact: true }).click();
  await page.getByRole("button", { name: "确认重置本地数据", exact: true }).click();
  const beforeImport = await page.evaluate((key) => localStorage.getItem(key), storageKey);
  await chooseSnapshot(page, exported.text);
  const preview = page.getByRole("group", { name: "校验通过，确认替换当前数据？" });
  await expect(preview).toBeVisible();
  await expect(preview.getByRole("definition")).toHaveText(["2", "1", "1", "2", "1", "0", "0"]);
  await expect(page.getByText(syntheticReminderTitle, { exact: true })).toHaveCount(0);
  await expect(page.getByText("SYNTHETIC-PRIVATE-FILENAME.json", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "取消导入", exact: true })).toBeFocused();
  await expectNoOverflow(page);
  await page.keyboard.press("Escape");
  await expect(preview).toHaveCount(0);
  await expect(page.getByRole("button", { name: "选择 JSON 快照", exact: true })).toBeFocused();
  expect(await page.evaluate((key) => localStorage.getItem(key), storageKey)).toBe(beforeImport);

  await chooseSnapshot(page, exported.text);
  await expect(preview).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "确认替换并导入", exact: true })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("main").getByRole("status")).toContainText("快照已导入并保存到当前浏览器");
  await expect(page.getByLabel("当前本地记录数量").getByRole("definition")).toHaveText(["2", "1", "1", "2", "1", "0", "0"]);
  await page.reload();
  await expect(page.getByLabel("当前本地记录数量").getByRole("definition")).toHaveText(["2", "1", "1", "2", "1", "0", "0"]);
  await page.goto("/todo-list");
  await expect(page.getByText(syntheticReminderTitle, { exact: true })).toBeVisible();
  expect(transfers).toEqual([]);
});

test("坏快照被拒绝，写入失败保留原记录并可重试导入", { tag: ["@desktop", "@mobile"] }, async ({ page }) => {
  await initializeSnapshot(page);
  await page.goto("/settings");
  const original = await page.evaluate((key) => localStorage.getItem(key), storageKey);
  await chooseSnapshot(page, "{SYNTHETIC-BROKEN-CONTENT");
  await expect(page.getByRole("main").getByRole("alert")).toContainText("文件不是有效的工作台快照");
  expect(await page.evaluate((key) => localStorage.getItem(key), storageKey)).toBe(original);
  await expect(page.getByText("SYNTHETIC-BROKEN-CONTENT", { exact: true })).toHaveCount(0);

  const replacement = JSON.stringify({ ...snapshot, reminders: [] });
  await chooseSnapshot(page, replacement);
  await expect(page.getByRole("button", { name: "确认替换并导入", exact: true })).toBeVisible();
  await page.evaluate(() => {
    const nativeSetItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === "ophth-workbench:v1") {
        Storage.prototype.setItem = nativeSetItem;
        throw new DOMException("Synthetic quota failure", "QuotaExceededError");
      }
      nativeSetItem.call(this, key, value);
    };
  });
  await page.getByRole("button", { name: "确认替换并导入", exact: true }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("当前数据和原快照未改变");
  await expect(page.getByLabel("当前本地记录数量").getByRole("definition")).toHaveText(["2", "1", "1", "2", "1", "0", "0"]);
  expect(await page.evaluate((key) => localStorage.getItem(key), storageKey)).toBe(original);
  await expectNoOverflow(page);

  await page.getByRole("button", { name: "确认替换并导入", exact: true }).click();
  await expect(page.getByRole("main").getByRole("status")).toContainText("快照已导入并保存到当前浏览器");
  await expect(page.getByLabel("当前本地记录数量").getByRole("definition")).toHaveText(["2", "1", "1", "2", "0", "0", "0"]);
  await page.reload();
  await expect(page.getByLabel("当前本地记录数量").getByRole("definition")).toHaveText(["2", "1", "1", "2", "0", "0", "0"]);
});

test("不可读原始快照可原样下载，确认恢复后解除异常", { tag: ["@desktop", "@mobile"] }, async ({ page }) => {
  const transfers = trackSnapshotTransfers(page);
  const raw = "{SYNTHETIC-UNREAD-SNAPSHOT";
  await initializeSnapshot(page, raw);
  await page.goto("/settings");
  await expect(page.getByRole("button", { name: "下载原始不可读快照", exact: true })).toBeVisible();
  const exported = await readDownload(page, "下载原始不可读快照");
  expect(exported.text).toBe(raw);
  expect(exported.name).toMatch(/^ophth-workbench-unread-snapshot-/);
  expect(await page.evaluate((key) => localStorage.getItem(key), storageKey)).toBe(raw);
  await expect(page.getByText(raw, { exact: true })).toHaveCount(0);
  const memoryExport = await readDownload(page, "导出 JSON 快照");
  expect(JSON.parse(memoryExport.text)).toMatchObject({ version: 1 });
  expect(memoryExport.text).not.toBe(raw);

  await chooseSnapshot(page, JSON.stringify(snapshot));
  await expect(page.getByText("确认导入还会覆盖原始不可读快照，请先下载原文留存。", { exact: true })).toBeVisible();
  await expectNoOverflow(page);
  await page.getByRole("button", { name: "确认替换并导入", exact: true }).click();
  await expect(page.getByRole("main").getByRole("status")).toContainText("快照已导入并保存到当前浏览器");
  await expect(page.getByRole("button", { name: "下载原始不可读快照", exact: true })).toHaveCount(0);
  await page.reload();
  await expect(page.getByText("本地存储正常", { exact: true })).toBeVisible();
  expect(transfers).toEqual([]);
});

test("重置失败保留当前记录和原快照，取消或明确重试后才继续", { tag: ["@desktop", "@mobile"] }, async ({ page }, testInfo) => {
  const transfers = trackSnapshotTransfers(page);
  await initializeSnapshot(page);
  await page.goto("/settings");
  await expect(page.getByText("本地存储正常", { exact: true })).toBeVisible();
  const original = await page.evaluate((key) => localStorage.getItem(key), storageKey);
  await page.evaluate((keyToFail) => {
    const nativeRemove = Storage.prototype.removeItem;
    Storage.prototype.removeItem = function (key) {
      if (key === keyToFail) {
        Storage.prototype.removeItem = nativeRemove;
        throw new DOMException("Synthetic reset failure", "SecurityError");
      }
      nativeRemove.call(this, key);
    };
  }, storageKey);
  await page.getByRole("button", { name: "清空本地数据", exact: true }).click();
  const confirmation = page.getByRole("group", { name: "确认覆盖当前本地数据？", exact: true });
  const confirm = confirmation.getByRole("button", { name: "确认重置本地数据", exact: true });
  await confirm.click();
  await expect(page.getByRole("main").getByRole("status")).toContainText("当前页面内容和原快照均保持原样");
  await expect(confirm).toBeFocused();
  await expect(page.getByLabel("当前本地记录数量").getByRole("definition")).toHaveText(["2", "1", "1", "2", "1", "0", "0"]);
  expect(await page.evaluate((key) => localStorage.getItem(key), storageKey)).toBe(original);
  if (testInfo.project.name === "desktop") {
    for (const width of [1440, 390, 320]) {
      await page.setViewportSize({ width, height: 1000 });
      await page.getByRole("main").getByRole("status").evaluate((node) => node.scrollIntoView({ block: "center", behavior: "instant" }));
      await expectNoOverflow(page);
      await page.screenshot({ path: `../../docs/screenshots/reliability/reset-failed-${width}.png` });
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
  }
  const exported = await readDownload(page, "导出 JSON 快照");
  expect(JSON.parse(exported.text)).toMatchObject(snapshot);
  await confirmation.getByRole("button", { name: "取消", exact: true }).click();
  await expect(confirmation).toHaveCount(0);
  expect(await page.evaluate((key) => localStorage.getItem(key), storageKey)).toBe(original);
  await page.getByRole("button", { name: "清空本地数据", exact: true }).click();
  await confirm.click();
  await expect(page.getByRole("main").getByRole("status")).toContainText("本地数据已清空，可以开始使用");
  expect(await page.evaluate((key) => localStorage.getItem(key), storageKey)).toBeNull();
  await page.reload();
  const resetExport = await readDownload(page, "导出 JSON 快照");
  expect(resetExport.text).not.toContain(syntheticReminderTitle);
  expect(transfers).toEqual([]);
});
