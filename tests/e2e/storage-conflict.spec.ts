import { expect, test, type Page } from "@playwright/test";
import type { InboxItem } from "@ophth-workbench/shared";

const storageKey = "ophth-workbench:v1";
const memoryTitle = "合成双页验证：A 尚未保存的记录";
const editedMemoryTitle = "合成双页验证：A 冲突后继续编辑的记录";
const storedTitle = "合成双页验证：B 已保存的记录";
const conflictMessage = "另一标签页已保存不同版本；本页更改仍保留在内存，尚未覆盖存储版本。";

async function addInboxRecord(page: Page, content: string) {
  await page.getByRole("button", { name: "新增记录", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "新增记录", exact: true });
  await dialog.getByRole("textbox", { name: "内容", exact: true }).fill(content);
  await dialog.getByRole("button", { name: "保存到待整理", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 3, name: content, exact: true })).toBeVisible();
}

async function readDownloadedSnapshot(page: Page, buttonName: string) {
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: buttonName, exact: true }).click();
  const download = await downloading;
  const stream = await download.createReadStream();
  if (!stream) throw new Error("Download did not produce a stream");
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk));
  return JSON.parse(Buffer.concat(chunks).toString("utf-8")) as { inboxItems: InboxItem[] };
}

async function captureConflictWidths(page: Page, state: "conflict" | "confirm") {
  for (const width of [1440, 320]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.getByRole("button", { name: state === "confirm" ? "确认载入已保存版本" : "下载存储版本", exact: true }).scrollIntoViewIfNeeded();
    const dimensions = await page.evaluate(() => ({
      content: Math.max(document.body.scrollWidth, document.documentElement.scrollWidth),
      viewport: document.documentElement.clientWidth,
    }));
    expect(dimensions.content).toBeLessThanOrEqual(dimensions.viewport + 1);
    await page.screenshot({ path: `../../docs/screenshots/storage-conflict/${state}-${width}.png` });
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
}

test("两个同源页面的保存冲突保留双方版本，确认载入后才放弃本页更改", { tag: "@desktop" }, async ({ page, context }) => {
  await page.addInitScript((key) => {
    if (localStorage.getItem(key)) return;
    localStorage.setItem(key, JSON.stringify({
      version: 1,
      inboxItems: [],
      projects: [],
      reminders: [],
      wardEncounters: [],
      calendarEvents: [],
      auditEvents: [],
      readingRecords: [],
      personalEntries: [],
    }));
  }, storageKey);
  await page.goto("/inbox");
  await expect(page.getByRole("button", { name: "新增记录", exact: true })).toBeEnabled();
  const otherPage = await context.newPage();
  await otherPage.goto("/inbox");
  await expect(otherPage.getByRole("button", { name: "新增记录", exact: true })).toBeEnabled();

  // This replacement belongs only to A's JavaScript realm. B keeps native storage.
  const restoreStorage = await page.evaluateHandle((keyToFail) => {
    const nativeSetItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key: string, value: string) {
      if (key === keyToFail) throw new DOMException("Synthetic page A quota failure", "QuotaExceededError");
      return nativeSetItem.call(this, key, value);
    };
    return () => { Storage.prototype.setItem = nativeSetItem; };
  }, storageKey);

  await addInboxRecord(page, memoryTitle);
  const persistenceAlert = page.getByRole("alert", { name: "本机保存状态", exact: true });
  await expect(persistenceAlert).toContainText("更改尚未保存到浏览器");
  await expect(page.getByRole("button", { name: "重试保存", exact: true })).toBeVisible();
  await expect(otherPage.getByRole("heading", { level: 3, name: memoryTitle, exact: true })).toHaveCount(0);

  await addInboxRecord(otherPage, storedTitle);
  await expect(otherPage.getByRole("alert", { name: "本机保存状态", exact: true })).toHaveCount(0);
  const storedRaw = await otherPage.evaluate((key) => localStorage.getItem(key), storageKey);
  expect(storedRaw).not.toBeNull();
  expect(JSON.parse(storedRaw!).inboxItems.map((item: InboxItem) => item.content)).toEqual([storedTitle]);
  await expect(persistenceAlert).toContainText(conflictMessage);
  await expect(page.getByRole("heading", { level: 3, name: memoryTitle, exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { level: 3, name: storedTitle, exact: true })).toHaveCount(0);

  await restoreStorage.evaluate((restore) => restore());
  await restoreStorage.dispose();
  await page.getByRole("button", { name: `编辑记录：${memoryTitle}`, exact: true }).click();
  const editDialog = page.getByRole("dialog", { name: "编辑记录", exact: true });
  await editDialog.getByRole("textbox", { name: "内容", exact: true }).fill(editedMemoryTitle);
  await editDialog.getByRole("button", { name: "保存修改", exact: true }).click();
  await expect(editDialog).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 3, name: editedMemoryTitle, exact: true })).toBeVisible();
  await expect(persistenceAlert).toContainText(conflictMessage);
  expect(await page.evaluate((key) => localStorage.getItem(key), storageKey)).toBe(storedRaw);
  expect(await otherPage.evaluate((key) => localStorage.getItem(key), storageKey)).toBe(storedRaw);

  // Client navigation preserves A's unsaved in-memory state for recovery.
  await persistenceAlert.getByRole("link", { name: "前往设置处理", exact: true }).click();
  await expect(page).toHaveURL(/\/settings$/);
  await expect(page.getByRole("button", { name: "下载存储版本", exact: true })).toBeVisible();
  await captureConflictWidths(page, "conflict");
  const memoryExport = await readDownloadedSnapshot(page, "导出 JSON 快照");
  const storedExport = await readDownloadedSnapshot(page, "下载存储版本");
  expect(memoryExport.inboxItems.map((item) => item.content)).toEqual([editedMemoryTitle]);
  expect(storedExport.inboxItems.map((item) => item.content)).toEqual([storedTitle]);
  expect(await page.evaluate((key) => localStorage.getItem(key), storageKey)).toBe(storedRaw);

  await page.getByRole("button", { name: "载入已保存版本", exact: true }).click();
  await expect(page.getByRole("button", { name: "确认载入已保存版本", exact: true })).toBeVisible();
  await captureConflictWidths(page, "confirm");
  await page.getByRole("button", { name: "保留本页更改", exact: true }).click();
  await expect(page.getByRole("button", { name: "确认载入已保存版本", exact: true })).toHaveCount(0);
  await expect(persistenceAlert).toContainText(conflictMessage);
  expect(await page.evaluate((key) => localStorage.getItem(key), storageKey)).toBe(storedRaw);

  await page.getByRole("button", { name: "载入已保存版本", exact: true }).click();
  await page.getByRole("button", { name: "确认载入已保存版本", exact: true }).click();
  await expect(persistenceAlert).toHaveCount(0);
  await expect(page.getByRole("button", { name: "确认载入已保存版本", exact: true })).toHaveCount(0);
  await expect(page.getByText("本地存储正常", { exact: true })).toBeVisible();
  expect(await page.evaluate((key) => localStorage.getItem(key), storageKey)).toBe(storedRaw);
  const loadedExport = await readDownloadedSnapshot(page, "导出 JSON 快照");
  expect(loadedExport.inboxItems.map((item) => item.content)).toEqual([storedTitle]);

  await page.goto("/inbox");
  await expect(page.getByRole("heading", { level: 3, name: storedTitle, exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { level: 3, name: editedMemoryTitle, exact: true })).toHaveCount(0);
  await otherPage.reload();
  await expect(otherPage.getByRole("heading", { level: 3, name: storedTitle, exact: true })).toBeVisible();
  await expect(otherPage.getByRole("heading", { level: 3, name: editedMemoryTitle, exact: true })).toHaveCount(0);
});
