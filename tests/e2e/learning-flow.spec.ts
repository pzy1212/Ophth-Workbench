import { expect, test, type Page } from "@playwright/test";
import { dailyEntries, mockDailyLearning } from "./helpers/daily-fixture";

const key = "ophth-workbench:v1";
const lesson = dailyEntries.find((entry) => entry.kind === "lesson")!;
const report = dailyEntries.find((entry) => entry.kind === "case")!;

async function freshWorkspace(page: Page) {
  await mockDailyLearning(page.context());
  await page.clock.setFixedTime(new Date("2026-09-12T10:00:00+08:00"));
  await page.addInitScript(() => {
    if (localStorage.getItem("ophth-workbench:v1")) return;
    localStorage.setItem("ophth-workbench:v1", JSON.stringify({
      version: 1, inboxItems: [], projects: [], reminders: [], wardEncounters: [],
      calendarEvents: [], auditEvents: [], readingRecords: [], personalEntries: [],
    }));
  });
}

test("学习进度、笔记、自测与本周回顾通过快照完整恢复", { tag: ["@desktop", "@mobile"] }, async ({ page }) => {
  await freshWorkspace(page);
  const transfers: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (["http:", "https:"].includes(url.protocol) && !["localhost", "127.0.0.1"].includes(url.hostname)) transfers.push("external request");
    if ((request.postData() ?? "").includes("合成学习笔记")) transfers.push("note in request");
  });
  await page.goto("/review");
  const summary = page.getByRole("region", { name: "本周摘要" });
  await expect(summary.locator(".kpi .v .vh")).toHaveText(["0", "0", "0", "0"]);

  await page.goto(`/learn/daily/${lesson.id}`);
  const reading = page.getByRole("region", { name: "我的学习", exact: true });
  await reading.getByRole("button", { name: "开始学习", exact: true }).click();
  await reading.getByRole("button", { name: "收藏", exact: true }).click();
  await reading.getByRole("button", { name: "添加笔记", exact: true }).click();
  await reading.getByRole("textbox", { name: "个人笔记", exact: true }).fill("合成学习笔记：复核来源后整理重点。");
  await reading.getByRole("button", { name: "保存笔记", exact: true }).click();
  const quiz = page.getByRole("form", { name: "疾病学习自测" });
  await quiz.getByRole("button", { name: "提交自测", exact: true }).click();
  await expect(quiz.getByRole("alert")).toContainText("未作答");
  for (const [index, question] of lesson.quiz.entries()) {
    await quiz.locator("fieldset").nth(index).getByRole("radio").nth(question.correctChoiceIndex).check();
  }
  await quiz.getByRole("button", { name: "提交自测", exact: true }).click();
  await expect(quiz.getByRole("status")).toContainText(`答对 ${lesson.quiz.length} / ${lesson.quiz.length} 题`);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(await page.evaluate(() => document.documentElement.clientWidth));
  await reading.getByRole("button", { name: "标记完成", exact: true }).click();
  await page.reload();
  await expect(reading).toContainText("已学完");
  await expect(reading).toContainText("合成学习笔记");
  await expect(quiz.getByRole("status")).toContainText("自测结果已保存");
  await page.goto("/learn");
  const dailyLesson = page.getByRole("region", { name: "每日疾病学习", exact: true }).getByRole("listitem").filter({ has: page.getByRole("link", { name: lesson.title, exact: true }) });
  await expect(dailyLesson.getByText("已完成", { exact: true })).toBeVisible();
  await expect(dailyLesson.getByRole("link", { name: lesson.title, exact: true })).toHaveAttribute("href", `/learn/daily/${lesson.id}`);

  await page.goto(`/cases/daily/${report.id}`);
  const caseReading = page.getByRole("region", { name: "我的阅读", exact: true });
  await caseReading.getByRole("button", { name: "开始阅读", exact: true }).click();
  await caseReading.getByRole("button", { name: "标记完成", exact: true }).click();
  await page.goto("/review");
  await expect(summary.locator(".kpi .v .vh")).toHaveText(["1", "1", "0", "0"]);
  await expect(page.getByRole("region", { name: "学习积累" }).getByRole("link", { name: lesson.title })).toBeVisible();

  await page.goto("/settings");
  const original = JSON.parse(await page.evaluate((storageKey) => localStorage.getItem(storageKey)!, key));
  const pending = page.waitForEvent("download");
  await page.getByRole("button", { name: "导出 JSON 快照", exact: true }).click();
  const download = await pending;
  const stream = await download.createReadStream();
  if (!stream) throw new Error("Missing snapshot download");
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk));
  const exported = Buffer.concat(chunks);
  expect(JSON.parse(exported.toString()).readingRecords).toEqual(original.readingRecords);
  await page.getByRole("button", { name: "清空本地数据", exact: true }).click();
  await page.getByRole("button", { name: "确认重置本地数据", exact: true }).click();
  await expect(page.getByRole("main").getByRole("status")).toContainText("本地数据已清空，可以开始使用。");
  const choosing = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "选择 JSON 快照", exact: true }).click();
  await (await choosing).setFiles({ name: "synthetic-learning.json", mimeType: "application/json", buffer: exported });
  await page.getByRole("button", { name: "确认替换并导入", exact: true }).click();
  await expect(page.getByRole("main").getByRole("status")).toContainText("快照已导入并保存");
  await page.reload();
  const restored = JSON.parse(await page.evaluate((storageKey) => localStorage.getItem(storageKey)!, key));
  expect(restored.readingRecords).toEqual(original.readingRecords);
  await page.goto(`/learn/daily/${lesson.id}`);
  await quiz.getByRole("button", { name: "重新作答", exact: true }).click();
  await expect(quiz.getByRole("button", { name: "提交自测", exact: true })).toBeVisible();
  await expect(reading).toContainText("已学完");
  await reading.getByRole("button", { name: "重新打开", exact: true }).click();
  await page.goto("/review");
  await expect(summary.locator(".kpi .v .vh")).toHaveText(["0", "1", "0", "0"]);
  expect(transfers).toEqual([]);
});

test("首页待办完成与撤销后键盘焦点可继续使用 @desktop", async ({ page }) => {
  await freshWorkspace(page);
  await page.goto("/");
  const title = page.getByRole("textbox", { name: "新建提醒事项", exact: true });
  await title.fill("合成焦点待办");
  await page.getByRole("button", { name: "添加提醒事项", exact: true }).click();
  await page.getByRole("checkbox", { name: "完成：合成焦点待办", exact: true }).focus();
  await page.keyboard.press("Space");
  await expect(page.getByRole("checkbox", { name: "完成：合成焦点待办", exact: true })).toHaveCount(0);
  await expect(title).toBeFocused();
  await title.fill("合成撤销待办");
  await page.getByRole("button", { name: "添加提醒事项", exact: true }).click();
  await page.getByRole("button", { name: "删除事项：合成撤销待办", exact: true }).click();
  await page.getByRole("button", { name: "删除", exact: true }).click();
  await page.getByRole("button", { name: "撤销", exact: true }).click();
  await expect(page.getByRole("checkbox", { name: "完成：合成撤销待办", exact: true })).toBeFocused();
});
