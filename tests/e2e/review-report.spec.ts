import { expect, test } from "@playwright/test";
import { inboxItems, projects, wardEncounters } from "@ophth-workbench/shared";

const storageKey = "ophth-workbench:v1";
const timestamp = "2026-09-12T02:00:00Z";
const caseTitle = "合成每日病例：历史回顾边界";
const lessonTitle = "合成每日疾病：历史回顾边界";
const readingBase = {
  status: "completed", bookmarked: false, note: "SYNTHETIC-PRIVATE-READING-NOTE",
  startedAt: "2026-09-01T00:00:00Z", updatedAt: timestamp, quizAnswers: {},
};
const snapshot = {
  version: 1, projects, inboxItems: [{ ...inboxItems[0]!, status: "unprocessed" }],
  reminders: [], personalEntries: [], calendarEvents: [], auditEvents: [],
  readingRecords: [
    { ...readingBase, id: "synthetic-current-case", kind: "case", contentId: "daily-case-2026-09-05-abcdef123456", contentTitle: caseTitle, completedAt: "2026-09-05T16:00:00Z" },
    { ...readingBase, id: "synthetic-old-lesson", kind: "lesson", contentId: "daily-lesson-2026-09-01-abcdef123456", contentTitle: lessonTitle, completedAt: "2026-09-05T15:59:59Z" },
  ],
  wardEncounters: ["2026-09-05", "2026-09-12"].map((date, index) => ({
    ...wardEncounters[0]!, id: `synthetic-review-ward-${index}`, date,
    patientName: `模拟患者 SYNTHETIC-PRIVATE-NAME-${index}`,
    primaryDiagnosis: "SYNTHETIC-PRIVATE-DIAGNOSIS", note: "SYNTHETIC-PRIVATE-WARD-NOTE",
    procedure: "SYNTHETIC-PRIVATE-PROCEDURE",
  })),
};

test("历史七日回顾与本机报告使用同一区间，Ward 仅导出汇总", { tag: ["@desktop", "@mobile"] }, async ({ page }, testInfo) => {
  await page.clock.setFixedTime(new Date(timestamp));
  await page.addInitScript(({ key, value }) => localStorage.setItem(key, value), { key: storageKey, value: JSON.stringify(snapshot) });
  const externalRequests: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (["https:", "http:"].includes(url.protocol) && !["127.0.0.1", "localhost"].includes(url.hostname)) externalRequests.push("external");
    if (/SYNTHETIC-PRIVATE/.test(`${request.url()} ${request.postData() ?? ""}`)) externalRequests.push("private content");
  });
  await page.goto("/review");
  const summary = page.getByRole("region", { name: "本周摘要" });
  const learning = page.getByRole("region", { name: "学习积累" });
  await expect(summary.locator(".kpi .v .vh")).toHaveText(["0", "1", "1", "1"]);
  const range = page.getByRole("group", { name: "回顾范围", exact: true });
  const face = range.getByRole("button", { name: /^回顾范围：/ });
  await expect(face).toHaveAccessibleName("回顾范围：本次回顾 9/6 – 9/12 · 7 天");
  await expect(range.getByRole("button", { name: "后七天", exact: true })).toBeDisabled();
  await range.getByRole("button", { name: "前七天", exact: true }).click();
  await expect(page.getByLabel("回顾截至日期")).toHaveValue("2026-09-05");
  await expect(face).toHaveAccessibleName("回顾范围：回顾 8/30 – 9/5 · 7 天");
  await expect(summary.locator(".kpi .v .vh")).toHaveText(["1", "0", "1", "1"]);
  await expect(learning.getByRole("link", { name: lessonTitle, exact: true })).toBeVisible();
  await expect(learning.getByRole("link", { name: caseTitle, exact: true })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "科研推进" })).toContainText("当前状态");
  const pendingDownload = page.waitForEvent("download");
  await page.getByRole("button", { name: "导出回顾", exact: true }).click();
  const download = await pendingDownload;
  expect(download.suggestedFilename()).toBe("ophth-review-2026-08-30-to-2026-09-05.txt");
  const stream = await download.createReadStream();
  if (!stream) throw new Error("Missing synthetic review download");
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk));
  const report = Buffer.concat(chunks).toString("utf8");
  expect(report).toContain(lessonTitle);
  expect(report).not.toContain(caseTitle);
  expect(report).toContain("当前状态");
  expect(report).not.toMatch(/SYNTHETIC-PRIVATE|synthetic-review-ward/);
  expect(await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), storageKey)).toEqual(snapshot);
  for (const width of testInfo.project.name === "mobile" ? [390, 320] : [1440]) {
    await page.setViewportSize({ width, height: width === 1440 ? 1000 : 844 });
    await expect(face).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: `../../docs/screenshots/review-report/history-${width}.png`, fullPage: width === 1440 });
  }
  await face.click();
  await range.getByRole("option", { name: /^截至今天 / }).click();
  await expect(face).toHaveAccessibleName("回顾范围：本次回顾 9/6 – 9/12 · 7 天");
  await expect(summary.locator(".kpi .v .vh")).toHaveText(["0", "1", "1", "1"]);
  const previous = range.getByRole("button", { name: "前七天", exact: true });
  await previous.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("回顾截至日期")).toHaveValue("2026-09-05");
  expect(externalRequests).toEqual([]);
});
