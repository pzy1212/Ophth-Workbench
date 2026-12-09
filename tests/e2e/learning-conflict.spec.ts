import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";
import { dailyEntries, mockDailyLearning } from "./helpers/daily-fixture";

const storageKey = "ophth-workbench:v1";
const lesson = dailyEntries.find((entry) => entry.kind === "lesson")!;
const lessonPath = `/learn/daily/${lesson.id}`;

test.setTimeout(60_000);

async function freshWorkspace(page: Page) {
  await mockDailyLearning(page.context());
  await page.clock.setFixedTime(new Date("2026-09-12T10:00:00+08:00"));
  await page.addInitScript((key) => {
    if (localStorage.getItem(key)) return;
    localStorage.setItem(key, JSON.stringify({
      version: 1, inboxItems: [], projects: [], reminders: [], wardEncounters: [],
      calendarEvents: [], auditEvents: [], readingRecords: [], personalEntries: [],
    }));
  }, storageKey);
}

async function captureConflict(page: Page, alert: Locator, name: string, testInfo: TestInfo) {
  const widths = testInfo.project.name === "mobile" ? [390, 320] : [1440];
  for (const width of widths) {
    await page.setViewportSize({ width, height: 1000 });
    await alert.evaluate((node) => node.scrollIntoView({ block: "center", behavior: "instant" }));
    await expect(alert).toBeVisible();
    await expect(alert).toBeInViewport({ ratio: 1 });
    const dimensions = await page.evaluate(() => ({
      content: Math.max(document.body.scrollWidth, document.documentElement.scrollWidth),
      viewport: document.documentElement.clientWidth,
    }));
    expect(dimensions.content).toBeLessThanOrEqual(dimensions.viewport + 1);
    const bounds = await alert.boundingBox();
    expect(bounds).not.toBeNull();
    expect(bounds!.x).toBeGreaterThanOrEqual(0);
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width + 1);
    await page.screenshot({ path: `../../docs/screenshots/reliability/${name}-${width}.png` });
  }
  await page.setViewportSize({ width: widths[0]!, height: 1000 });
}

async function enterNote(page: Page, note: string) {
  const reading = page.getByRole("region", { name: "我的学习", exact: true });
  await reading.getByRole("button", { name: /^(添加|编辑)笔记$/ }).click();
  await reading.getByRole("textbox", { name: "个人笔记", exact: true }).fill(note);
  return reading;
}

async function chooseAnswers(page: Page, correct: boolean) {
  const quiz = page.getByRole("form", { name: "疾病学习自测", exact: true });
  for (const [index, question] of lesson.quiz.entries()) {
    const choice = correct ? question.correctChoiceIndex : (question.correctChoiceIndex + 1) % question.choices.length;
    await quiz.locator("fieldset").nth(index).getByRole("radio").nth(choice).check();
  }
  return quiz;
}

test("同源双页笔记更新保留草稿，选择最新或我的草稿后才保存", { tag: ["@desktop", "@mobile"] }, async ({ page, context }, testInfo) => {
  await freshWorkspace(page);
  await page.goto(lessonPath);
  const otherPage = await context.newPage();
  await otherPage.clock.setFixedTime(new Date("2026-09-12T10:00:00+08:00"));
  await otherPage.goto(lessonPath);
  const draft = "合成笔记 A：尚未提交的阅读要点。";
  const latest = "合成笔记 B：另一标签页保存的新要点。";
  const reading = await enterNote(page, draft);
  const otherReading = await enterNote(otherPage, latest);
  await otherReading.getByRole("button", { name: "保存笔记", exact: true }).click();
  const conflict = reading.getByRole("alert");
  const input = reading.getByRole("textbox", { name: "个人笔记", exact: true });
  const save = reading.getByRole("button", { name: "保存笔记", exact: true });
  await expect(conflict).toContainText("笔记已有更新，你的草稿已保留");
  await expect(conflict).toContainText(latest);
  await expect(input).toHaveValue(draft);
  await expect(save).toBeDisabled();
  await captureConflict(page, conflict, "note-conflict", testInfo);
  await conflict.getByRole("button", { name: "载入最新笔记", exact: true }).press("Enter");
  await expect(input).toHaveValue(latest);
  await expect(input).toBeFocused();
  await expect(save).toBeEnabled();
  await save.click();

  const finalDraft = "合成笔记 A：明确选择保留的修订草稿。";
  await enterNote(page, finalDraft);
  await enterNote(otherPage, "合成笔记 B：再次保存的版本。");
  await otherReading.getByRole("button", { name: "保存笔记", exact: true }).click();
  await expect(conflict).toContainText("笔记已有更新");
  await expect(input).toHaveValue(finalDraft);
  await expect(save).toBeDisabled();
  await conflict.getByRole("button", { name: "使用我的草稿", exact: true }).press("Enter");
  await expect(input).toHaveValue(finalDraft);
  await expect(input).toBeFocused();
  await save.click();
  await expect(reading.getByRole("textbox", { name: "个人笔记", exact: true })).toHaveCount(0);
  await expect(otherReading.getByText(finalDraft, { exact: true })).toBeVisible();
  await page.reload();
  await expect(reading.getByText(finalDraft, { exact: true })).toBeVisible();
});

test("同源双页自测保留未提交答案，明确选择我的作答后才替换结果", { tag: ["@desktop", "@mobile"] }, async ({ page, context }, testInfo) => {
  await freshWorkspace(page);
  await page.goto(lessonPath);
  const otherPage = await context.newPage();
  await otherPage.clock.setFixedTime(new Date("2026-09-12T10:00:00+08:00"));
  await otherPage.goto(lessonPath);
  const quiz = await chooseAnswers(page, false);
  const otherQuiz = await chooseAnswers(otherPage, true);
  await otherQuiz.getByRole("button", { name: "提交自测", exact: true }).click();
  await expect(otherQuiz.getByRole("status")).toContainText(`答对 ${lesson.quiz.length} / ${lesson.quiz.length} 题`);
  const conflict = quiz.getByRole("alert");
  await expect(conflict).toContainText("自测记录已有更新，你的作答已保留");
  for (const [index, question] of lesson.quiz.entries()) {
    const choice = (question.correctChoiceIndex + 1) % question.choices.length;
    await expect(quiz.locator("fieldset").nth(index).getByRole("radio").nth(choice)).toBeChecked();
  }
  await expect(quiz.getByRole("button", { name: "提交自测", exact: true })).toBeDisabled();
  await captureConflict(page, conflict, "quiz-conflict", testInfo);
  await conflict.getByRole("button", { name: "使用我的作答", exact: true }).press("Enter");
  await expect(quiz.getByRole("radio").first()).toBeFocused();
  await quiz.getByRole("button", { name: "提交自测", exact: true }).click();
  await expect(quiz.getByRole("status")).toContainText(`答对 0 / ${lesson.quiz.length} 题`);
  await expect(otherQuiz.getByRole("status")).toContainText(`答对 0 / ${lesson.quiz.length} 题`);
  await page.reload();
  await expect(quiz.getByRole("status")).toContainText(`答对 0 / ${lesson.quiz.length} 题`);
});

test("同源双页材料更新和删除均保留编辑草稿，不静默覆盖正文或重建记录", { tag: ["@desktop", "@mobile"] }, async ({ page, context }, testInfo) => {
  await freshWorkspace(page);
  await page.goto("/learn");
  // 页头主按钮（空状态里另有一个相同入口）。
  await page.getByRole("button", { name: "新增学习材料", exact: true }).first().click();
  const creator = page.getByRole("dialog", { name: "新增学习材料", exact: true });
  const originalTitle = "合成材料：双页修订验证";
  const originalBody = "合成正文：最初保存的材料内容。";
  await creator.getByRole("textbox", { name: "中文标题", exact: true }).fill(originalTitle);
  await creator.getByRole("textbox", { name: "正文", exact: true }).fill(originalBody);
  await creator.getByRole("textbox", { name: "来源题名", exact: true }).fill("合成来源：本机冲突测试");
  await creator.getByRole("button", { name: "添加材料", exact: true }).click();
  await expect(creator).toHaveCount(0);
  await page.getByRole("link", { name: "阅读材料", exact: true }).click();
  await expect(page.getByRole("heading", { name: originalTitle, exact: true })).toBeVisible();
  await expect(page).toHaveURL(/\/learn\/notes\/[^/]+$/);
  const detailPath = new URL(page.url()).pathname;
  const otherPage = await context.newPage();
  await otherPage.clock.setFixedTime(new Date("2026-09-12T10:00:00+08:00"));
  await otherPage.goto(detailPath);
  await page.getByRole("button", { name: "编辑材料", exact: true }).click();
  const editor = page.getByRole("dialog", { name: "编辑学习材料", exact: true });
  const draftTitle = "合成材料 A：尚未保存的标题";
  const latestBody = "合成正文 B：另一标签页已保存的新内容。";
  await editor.getByRole("textbox", { name: "中文标题", exact: true }).fill(draftTitle);
  await otherPage.getByRole("button", { name: "编辑材料", exact: true }).click();
  const otherEditor = otherPage.getByRole("dialog", { name: "编辑学习材料", exact: true });
  await otherEditor.getByRole("textbox", { name: "正文", exact: true }).fill(latestBody);
  await otherEditor.getByRole("button", { name: "保存修改", exact: true }).click();
  await expect(otherEditor).toHaveCount(0);
  const conflict = editor.getByRole("alert");
  await expect(conflict).toContainText("材料已有更新，你的草稿已保留");
  await expect(editor.getByRole("textbox", { name: "中文标题", exact: true })).toHaveValue(draftTitle);
  await expect(editor.getByRole("textbox", { name: "正文", exact: true })).toHaveValue(originalBody);
  await expect(editor.getByRole("button", { name: "保存修改", exact: true })).toBeDisabled();
  await captureConflict(page, conflict, "material-conflict", testInfo);
  await conflict.getByRole("button", { name: "载入最新材料", exact: true }).press("Enter");
  const titleInput = editor.getByRole("textbox", { name: "中文标题", exact: true });
  await expect(titleInput).toHaveValue(originalTitle);
  await expect(titleInput).toBeFocused();
  await expect(editor.getByRole("textbox", { name: "正文", exact: true })).toHaveValue(latestBody);
  await titleInput.fill(draftTitle);
  await editor.getByRole("button", { name: "保存修改", exact: true }).click();
  await expect(editor).toHaveCount(0);
  await expect(otherPage.getByRole("heading", { name: draftTitle, exact: true })).toBeVisible();
  await expect(otherPage.getByRole("article", { name: "材料正文", exact: true })).toContainText(latestBody);

  await page.getByRole("button", { name: "编辑材料", exact: true }).click();
  const deletedDraft = "合成材料 A：外页删除后仍需保留的草稿";
  await titleInput.fill(deletedDraft);
  await otherPage.getByRole("button", { name: "删除材料", exact: true }).click();
  await otherPage.getByRole("group", { name: `确认删除材料：${draftTitle}`, exact: true }).getByRole("button", { name: "确认删除", exact: true }).click();
  await expect(conflict).toContainText("这份材料已删除。草稿仍保留在表单中");
  await expect(editor).toBeVisible();
  await expect(titleInput).toHaveValue(deletedDraft);
  await expect(editor.getByRole("textbox", { name: "正文", exact: true })).toHaveValue(latestBody);
  await expect(editor.getByRole("button", { name: "保存修改", exact: true })).toBeDisabled();
  await expect(editor.getByRole("button", { name: "添加材料", exact: true })).toHaveCount(0);
  await captureConflict(page, conflict, "material-deleted-draft", testInfo);
  expect(await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!).personalEntries, storageKey)).toEqual([]);
  await editor.getByRole("button", { name: "关闭材料表单", exact: true }).click();
  await expect(page.getByRole("heading", { name: "未找到这份材料", exact: true })).toBeVisible();
});
