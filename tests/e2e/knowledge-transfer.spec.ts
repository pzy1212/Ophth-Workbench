import { expect, test, type Page } from "@playwright/test";
import {
  caseReports,
  wardEncounters,
  type PersonalKnowledgeEntry,
  type ReadingRecord,
} from "@ophth-workbench/shared";

const storageKey = "ophth-workbench:v1";
const timestamp = "2026-09-12T08:00:00.000Z";

function entry(id: string, kind: "case" | "lesson" = "case"): PersonalKnowledgeEntry {
  return {
    id, kind, title: `合成材料 ${id}`, englishTitle: null, specialty: "retina",
    body: "SYNTHETIC-TRANSFER-BODY\n合成来源摘记。", sourceTitle: "合成材料来源",
    sourceUrl: "https://example.invalid/synthetic-source", sourceDate: null,
    accessedAt: "2026-09-12", doi: null, pmid: null, createdAt: timestamp, updatedAt: timestamp,
  };
}

function reading(item: PersonalKnowledgeEntry): ReadingRecord {
  return {
    id: `reading-${item.id}`, kind: item.kind, contentId: item.id, status: "completed",
    bookmarked: true, note: "SYNTHETIC-TRANSFER-NOTE", startedAt: timestamp,
    completedAt: timestamp, updatedAt: timestamp, quizAnswers: {},
  };
}

function contentPackage(items: PersonalKnowledgeEntry[], readings: ReadingRecord[] = items.map(reading)) {
  return { format: "ophth-personal-library", version: 1, exportedAt: timestamp, personalEntries: items, readingRecords: readings };
}

function snapshot(items: PersonalKnowledgeEntry[]) {
  return {
    version: 1, inboxItems: [], projects: [], calendarEvents: [], auditEvents: [],
    reminders: [{ id: "synthetic-reminder-preserved", title: "合成待办保留", createdAt: timestamp, dueAt: null, location: null, completedAt: null }],
    wardEncounters: wardEncounters.slice(0, 1), personalEntries: items,
    readingRecords: items.map(reading),
  };
}

async function initialize(page: Page, raw: string) {
  await page.addInitScript(({ key, raw }) => {
    if (sessionStorage.getItem("synthetic-transfer-initialized")) return;
    localStorage.setItem(key, raw);
    sessionStorage.setItem("synthetic-transfer-initialized", "true");
  }, { key: storageKey, raw });
}

function trackTransfers(page: Page) {
  const transfers: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (["http:", "https:"].includes(url.protocol) && !["127.0.0.1", "localhost"].includes(url.hostname)) transfers.push("external request");
    if (/SYNTHETIC-TRANSFER|SYNTHETIC-PACKAGE/.test(`${request.url()} ${request.postData() ?? ""}`)) transfers.push("material in request");
  });
  return transfers;
}

async function choosePackage(page: Page, value: unknown) {
  const choosing = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "选择内容包", exact: true }).click();
  await (await choosing).setFiles({
    name: "SYNTHETIC-PACKAGE.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(value)),
  });
}

async function downloadPackage(page: Page) {
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "导出内容包", exact: true }).click();
  const download = await downloading;
  const stream = await download.createReadStream();
  if (!stream) throw new Error("Content package download produced no stream");
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk));
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

test("个人材料可按库或单篇导出，并可排除笔记和阅读进度", { tag: ["@desktop", "@mobile"] }, async ({ page }) => {
  const items = [entry("synthetic-case-a"), entry("synthetic-case-b"), entry("synthetic-lesson", "lesson")];
  const initial = snapshot(items);
  const transfers = trackTransfers(page);
  await initialize(page, JSON.stringify(initial));
  await page.goto("/cases");
  await page.getByRole("button", { name: "导入 / 导出材料", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "导入 / 导出材料", exact: true });
  await dialog.getByRole("button", { name: "导出材料", exact: true }).click();
  const exported = await downloadPackage(page);
  expect(Object.keys(exported).sort()).toEqual(["format", "version", "exportedAt", "personalEntries", "readingRecords"].sort());
  expect(exported.personalEntries).toEqual(items.slice(0, 2));
  expect(exported.readingRecords).toEqual(items.slice(0, 2).map(reading));
  await dialog.getByRole("checkbox", { name: "包含收藏、笔记与阅读进度", exact: true }).uncheck();
  const contentOnly = await downloadPackage(page);
  expect(contentOnly.personalEntries).toEqual(exported.personalEntries);
  expect(contentOnly.readingRecords).toEqual([]);
  expect(JSON.stringify(contentOnly)).not.toContain("SYNTHETIC-TRANSFER-NOTE");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("button", { name: "导入 / 导出材料", exact: true })).toBeFocused();
  await page.goto(`/cases/notes/${items[0]!.id}`);
  await page.getByRole("button", { name: "导出这份材料", exact: true }).click();
  const single = await downloadPackage(page);
  expect(single.personalEntries).toEqual([items[0]]);
  expect(single.readingRecords).toEqual([reading(items[0]!)]);
  expect(await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), storageKey)).toEqual(initial);
  expect(transfers).toEqual([]);
});

test("内容包预览可取消，合并保留本地冲突、工作记录和学习关联，重复导入不复制", { tag: ["@desktop", "@mobile"] }, async ({ page }) => {
  const existing = entry("synthetic-existing");
  const conflict = entry("synthetic-conflict");
  const newCase = entry("synthetic-new-case");
  const newLesson = entry("synthetic-new-lesson", "lesson");
  const initial = snapshot([existing, conflict]);
  initial.readingRecords.push({ ...reading(newCase), kind: "case", contentId: caseReports[0]!.id });
  const imported = contentPackage([existing, { ...conflict, body: "合成远端不同版本，不应覆盖本地。" }, newCase, newLesson]);
  const transfers = trackTransfers(page);
  await initialize(page, JSON.stringify(initial));
  await page.goto("/cases");
  await page.getByRole("button", { name: "导入 / 导出材料", exact: true }).click();
  await choosePackage(page, imported);
  const preview = page.getByRole("region", { name: "内容包导入预览", exact: true });
  await expect(preview).toBeVisible();
  await expect(preview).toContainText(conflict.title);
  await page.setViewportSize({ width: 320, height: 780 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "导入 / 导出材料", exact: true })).toHaveCount(0);
  expect(await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), storageKey)).toEqual(initial);
  await page.getByRole("button", { name: "导入 / 导出材料", exact: true }).click();
  await choosePackage(page, imported);
  await page.getByRole("button", { name: "确认合并导入", exact: true }).click();
  await expect(page.getByRole("dialog").getByRole("status")).toContainText("2");
  const saved = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), storageKey);
  expect(saved.personalEntries).toHaveLength(4);
  expect(saved.personalEntries.find((item: PersonalKnowledgeEntry) => item.id === conflict.id)).toEqual(conflict);
  for (const key of ["wardEncounters", "reminders", "inboxItems", "calendarEvents", "projects", "auditEvents"] as const) {
    expect(saved[key]).toEqual(initial[key]);
  }
  for (const original of initial.readingRecords) expect(saved.readingRecords).toContainEqual(original);
  expect(new Set(saved.readingRecords.map((record: ReadingRecord) => record.id)).size).toBe(saved.readingRecords.length);
  expect(saved.readingRecords.find((record: ReadingRecord) => record.contentId === newCase.id)).toMatchObject({ ...reading(newCase), id: expect.any(String) });
  expect(saved.readingRecords.find((record: ReadingRecord) => record.contentId === newLesson.id)).toEqual(reading(newLesson));
  await choosePackage(page, imported);
  await expect(preview).toBeVisible();
  await expect(page.getByRole("button", { name: "确认合并导入", exact: true })).toBeDisabled();
  await page.keyboard.press("Escape");
  await page.reload();
  await expect(page.getByRole("heading", { name: newCase.title, exact: true })).toBeVisible();
  await page.goto(`/learn/notes/${newLesson.id}`);
  await expect(page.getByRole("heading", { name: newLesson.title, exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "我的学习", exact: true })).toContainText("已学完");
  expect(transfers).toEqual([]);
});

test("无效内容包被拒绝，合并写入失败不改变原数据并可重试", { tag: ["@desktop", "@mobile"] }, async ({ page }) => {
  const initial = snapshot([entry("synthetic-preserved")]);
  await initialize(page, JSON.stringify(initial));
  await page.goto("/learn");
  await page.getByRole("button", { name: "导入 / 导出材料", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "导入 / 导出材料", exact: true });
  await choosePackage(page, initial);
  await expect(dialog.getByRole("alert")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "确认合并导入", exact: true })).toHaveCount(0);
  expect(await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), storageKey)).toEqual(initial);
  await choosePackage(page, contentPackage([entry("synthetic-retry", "lesson")]));
  await page.evaluate(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === "ophth-workbench:v1") {
        Storage.prototype.setItem = original;
        throw new DOMException("Synthetic storage failure", "QuotaExceededError");
      }
      original.call(this, key, value);
    };
  });
  await dialog.getByRole("button", { name: "确认合并导入", exact: true }).click();
  await expect(dialog.getByRole("alert")).toBeVisible();
  expect(await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), storageKey)).toEqual(initial);
  await dialog.getByRole("button", { name: "确认合并导入", exact: true }).click();
  await expect(dialog.getByRole("status")).toContainText("1");
  await page.keyboard.press("Escape");
  await page.reload();
  await expect(page.getByRole("heading", { name: "合成材料 synthetic-retry", exact: true })).toBeVisible();
});

test("确认时重新核对本地变化，成功列表只显示实际新增材料 @desktop", async ({ page }) => {
  const newCase = entry("synthetic-race-case");
  const newLesson = entry("synthetic-race-lesson", "lesson");
  const initial = snapshot([]);
  await initialize(page, JSON.stringify(initial));
  await page.goto("/cases");
  await page.getByRole("button", { name: "导入 / 导出材料", exact: true }).click();
  await choosePackage(page, contentPackage([newCase, newLesson]));
  await expect(page.getByRole("region", { name: "内容包导入预览", exact: true })).toBeVisible();
  // Simulate a durable update whose storage event has not reached this tab yet.
  const concurrent = { ...newCase, kind: "lesson" as const, title: "合成并行新增的本地版本" };
  await page.evaluate(({ key, next }) => localStorage.setItem(key, JSON.stringify(next)), {
    key: storageKey, next: { ...initial, personalEntries: [concurrent] },
  });
  await page.getByRole("button", { name: "确认合并导入", exact: true }).click();
  const links = page.getByRole("list", { name: "本次新增材料", exact: true }).getByRole("link");
  await expect(links).toHaveCount(1);
  await expect(links).toHaveAttribute("href", `/learn/notes/${newLesson.id}`);
  const saved = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), storageKey);
  expect(saved.personalEntries).toEqual([concurrent, newLesson]);
  await links.click();
  await expect(page.getByRole("heading", { name: newLesson.title, exact: true })).toBeVisible();
});
