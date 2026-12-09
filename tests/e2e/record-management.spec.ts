import { expect, test, type Page } from "@playwright/test";
import type { InboxItem, Reminder } from "@ophth-workbench/shared";

const storageKey = "ophth-workbench:v1";

async function seedRecords(page: Page, inboxItems: InboxItem[] = [], reminders: Reminder[] = []) {
  await page.addInitScript(
    ({ key, inbox, todos }) => {
      if (window.localStorage.getItem(key)) return;
      window.localStorage.setItem(key, JSON.stringify({
        version: 1,
        inboxItems: inbox,
        projects: [],
        reminders: todos,
        wardEncounters: [],
        calendarEvents: [],
        auditEvents: [],
      }));
    },
    { key: storageKey, inbox: inboxItems, todos: reminders },
  );
}

/** 收件箱的状态胶囊：展开后选一项（选项后面跟着条数）。 */
async function inboxFilter(page: Page, label: "待整理" | "已归档" | "已忽略" | "全部") {
  const capsule = page.getByRole("group", { name: "按状态筛选", exact: true });
  await capsule.getByRole("button", { name: /^按状态筛选：/ }).click();
  await capsule.getByRole("option", { name: new RegExp(`^${label} `) }).click();
  await expect(capsule.getByRole("button", { name: new RegExp(`^按状态筛选：${label} `) })).toHaveAttribute("aria-expanded", "false");
}

async function readRecords(page: Page) {
  return page.evaluate((key) => JSON.parse(window.localStorage.getItem(key) ?? "null") as {
    inboxItems: InboxItem[];
    reminders: Reminder[];
  }, storageKey);
}

test("Inbox 编辑、整理与撤销保留完整原记录", { tag: ["@desktop", "@mobile"] }, async ({ page }, testInfo) => {
  const original: InboxItem = {
    id: "synthetic-inbox-retained-identity",
    kind: "literature-id",
    status: "filed",
    content: "合成文献标识 SYNTHETIC-042",
    capturedAt: "2026-08-01T03:14:15.926Z",
    sourceContext: "合成项目阅读记录",
    externalIdentifier: "SYNTHETIC-042",
    filedToEntityId: "synthetic-project-linked",
  };
  await seedRecords(page, [original]);
  await page.goto("/inbox");
  await inboxFilter(page, "已归档");
  const row = page.getByRole("listitem").filter({ hasText: original.content });
  const deleteButton = row.getByRole("button", { name: `删除记录：${original.content}`, exact: true });
  await deleteButton.click();
  const confirmation = page.getByRole("group", { name: "确认删除记录" });
  await expect(confirmation.getByRole("button", { name: "取消", exact: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(confirmation).toHaveCount(0);
  await expect(deleteButton).toBeFocused();
  await deleteButton.press("Enter");
  await confirmation.getByRole("button", { name: "删除", exact: true }).click();
  await expect.poll(async () => (await readRecords(page)).inboxItems).toEqual([]);
  const undo = page.getByRole("button", { name: "撤销", exact: true });
  await expect(undo).toBeFocused();
  await undo.press("Enter");
  await expect.poll(async () => (await readRecords(page)).inboxItems).toEqual([original]);

  const editButton = row.getByRole("button", { name: `编辑记录：${original.content}`, exact: true });
  await expect(editButton).toBeFocused();
  await editButton.press("Enter");
  const dialog = page.getByRole("dialog", { name: "编辑记录", exact: true });
  await expect(dialog.getByRole("textbox", { name: "内容", exact: true })).toBeFocused();
  await dialog.getByRole("textbox", { name: "内容", exact: true }).fill("   ");
  await dialog.getByRole("button", { name: "保存修改", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("请先写下");
  await expect.poll(async () => (await readRecords(page)).inboxItems).toEqual([original]);
  const content = "合成记录：更新 OCTA 阅读想法";
  await dialog.getByRole("textbox", { name: "内容", exact: true }).fill(`  ${content}  `);
  await dialog.getByRole("radiogroup", { name: "类型", exact: true }).getByText("论文想法", { exact: true }).click();
  await expect(dialog.getByRole("radio", { name: "论文想法" })).toBeChecked();
  await dialog.getByRole("button", { name: "保存修改", exact: true }).focus();
  await page.keyboard.press("Tab");
  await expect(dialog.getByRole("button", { name: "关闭编辑记录", exact: true })).toBeFocused();
  await page.screenshot({ path: testInfo.outputPath("inbox-edit.png"), fullPage: true });
  await dialog.getByRole("button", { name: "保存修改", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  const edited = { ...original, kind: "paper-idea", content, externalIdentifier: null };
  await expect.poll(async () => (await readRecords(page)).inboxItems).toEqual([edited]);
  await page.reload();
  await inboxFilter(page, "已归档");
  const editedRow = page.getByRole("listitem").filter({ hasText: content });
  await editedRow.getByRole("button", { name: "移回待整理", exact: true }).click();
  await inboxFilter(page, "待整理");
  await expect(editedRow).toBeVisible();
  await editedRow.getByRole("button", { name: "忽略", exact: true }).click();
  await inboxFilter(page, "已忽略");
  await editedRow.getByRole("button", { name: "移回待整理", exact: true }).click();
  await expect.poll(async () => (await readRecords(page)).inboxItems).toEqual([{ ...edited, status: "unprocessed" }]);
});

test("Todo 编辑保留创建和完成时间并可清空可选详情", { tag: ["@desktop", "@mobile"] }, async ({ page }, testInfo) => {
  const original: Reminder = {
    id: "synthetic-completed-reminder-edit",
    title: "合成事项：已完成的阅读记录",
    createdAt: "2026-07-01T01:02:03.456Z",
    completedAt: "2026-08-02T03:04:05.678Z",
    dueAt: "2026-08-01T09:10:11.123Z",
    location: "合成阅览室",
  };
  await seedRecords(page, [], [original]);
  await page.goto("/todo-list");
  const completed = page.getByRole("region", { name: "已完成", exact: true });
  const editButton = completed.getByRole("button", { name: `编辑事项：${original.title}`, exact: true });
  await editButton.click();
  const dialog = page.getByRole("dialog", { name: "编辑事项", exact: true });
  await expect(dialog.getByRole("textbox", { name: "事项", exact: true })).toBeFocused();
  await expect(dialog.getByLabel("日期与时间", { exact: true })).toHaveValue("2026-08-01T17:10");
  await dialog.getByRole("textbox", { name: "事项", exact: true }).fill("放弃的合成修改");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(editButton).toBeFocused();
  await expect.poll(async () => (await readRecords(page)).reminders).toEqual([original]);
  await editButton.press("Enter");
  await dialog.getByRole("textbox", { name: "事项", exact: true }).fill(" ");
  await dialog.getByRole("button", { name: "保存修改", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("请填写事项名称");
  const title = "合成事项：补充阅读记录详情";
  await dialog.getByRole("textbox", { name: "事项", exact: true }).fill(`  ${title}  `);
  await dialog.getByLabel("地点", { exact: true }).fill("  合成会议室 B  ");
  await page.screenshot({ path: testInfo.outputPath("todo-edit.png"), fullPage: true });
  await dialog.getByRole("button", { name: "保存修改", exact: true }).click();
  const edited = { ...original, title, location: "合成会议室 B" };
  await expect.poll(async () => (await readRecords(page)).reminders).toEqual([edited]);
  await expect(completed.getByRole("checkbox", { name: `重新打开：${title}` })).toBeChecked();
  await page.reload();
  await completed.getByRole("button", { name: `编辑事项：${title}`, exact: true }).click();
  await dialog.getByLabel("日期与时间", { exact: true }).fill("");
  await dialog.getByLabel("地点", { exact: true }).fill("");
  await dialog.getByRole("button", { name: "保存修改", exact: true }).click();
  const cleared = { ...edited, dueAt: null, location: null };
  await expect.poll(async () => (await readRecords(page)).reminders).toEqual([cleared]);
  await completed.getByRole("button", { name: `删除事项：${title}`, exact: true }).click();
  await page.getByRole("group", { name: "确认删除事项" }).getByRole("button", { name: "删除", exact: true }).click();
  await page.getByRole("button", { name: "撤销", exact: true }).click();
  await expect.poll(async () => (await readRecords(page)).reminders).toEqual([cleared]);
});

test("Today 与完整 Todo List 共享事项编辑及日期修改", { tag: ["@desktop", "@mobile"] }, async ({ page }) => {
  const original: Reminder = {
    id: "synthetic-today-reminder-edit",
    title: "合成事项：待安排阅读",
    createdAt: "2026-08-01T01:02:03.456Z",
    completedAt: null,
    dueAt: null,
    location: null,
  };
  await seedRecords(page, [], [original]);
  await page.goto("/");
  const today = page.getByRole("region", { name: "Todo List", exact: true });
  await today.getByRole("button", { name: `编辑事项：${original.title}`, exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "编辑事项", exact: true });
  const title = "合成事项：预约阅读讨论";
  await dialog.getByRole("textbox", { name: "事项", exact: true }).fill(title);
  await dialog.getByLabel("日期与时间", { exact: true }).fill("2030-04-04T09:45");
  await dialog.getByLabel("地点", { exact: true }).fill("合成讨论室");
  await dialog.getByRole("button", { name: "保存修改", exact: true }).click();
  const expected = { ...original, title, dueAt: "2030-04-04T01:45:00.000Z", location: "合成讨论室" };
  await expect.poll(async () => (await readRecords(page)).reminders).toEqual([expected]);
  await expect(today.getByText(title, { exact: true })).toBeVisible();
  await today.getByRole("link", { name: "查看全部待办", exact: true }).click();
  await expect(page).toHaveURL(/\/todo-list$/);
  await expect(page.getByRole("region", { name: "未完成", exact: true })).toContainText("合成讨论室");
  await page.reload();
  await expect.poll(async () => (await readRecords(page)).reminders).toEqual([expected]);
});

test("Inbox 与 Todo 按真实时刻排序并保留导入时间偏移", { tag: ["@desktop", "@mobile"] }, async ({ page }) => {
  const earlier = "2026-09-12T09:00:00+08:00";
  const later = "2026-09-12T02:00:00Z";
  const inbox: InboxItem[] = [
    {
      id: "synthetic-inbox-earlier",
      kind: "todo",
      status: "unprocessed",
      content: "合成记录：上海九点",
      capturedAt: earlier,
      sourceContext: null,
      externalIdentifier: null,
      filedToEntityId: null,
    },
    {
      id: "synthetic-inbox-later",
      kind: "todo",
      status: "unprocessed",
      content: "合成记录：上海十点",
      capturedAt: later,
      sourceContext: null,
      externalIdentifier: null,
      filedToEntityId: null,
    },
  ];
  const reminders: Reminder[] = [
    { id: "synthetic-due-later", title: "合成事项：较晚到期", createdAt: earlier, dueAt: later, completedAt: null, location: null },
    { id: "synthetic-due-earlier", title: "合成事项：较早到期", createdAt: earlier, dueAt: earlier, completedAt: null, location: null },
    { id: "synthetic-created-earlier", title: "合成事项：较早创建", createdAt: earlier, dueAt: null, completedAt: null, location: null },
    { id: "synthetic-created-later", title: "合成事项：较晚创建", createdAt: later, dueAt: null, completedAt: null, location: null },
    { id: "synthetic-completed-earlier", title: "合成事项：较早完成", createdAt: earlier, dueAt: null, completedAt: earlier, location: null },
    { id: "synthetic-completed-later", title: "合成事项：较晚完成", createdAt: earlier, dueAt: null, completedAt: later, location: null },
  ];
  await seedRecords(page, inbox, reminders);
  await page.goto("/inbox");
  await expect(page.getByRole("heading", { level: 3 })).toHaveText([
    "合成记录：上海十点",
    "合成记录：上海九点",
  ]);
  await page.goto("/todo-list");
  await expect(page.getByRole("region", { name: "未完成", exact: true }).getByRole("listitem").locator(".todo-t")).toHaveText([
    "合成事项：较早到期",
    "合成事项：较晚到期",
    "合成事项：较晚创建",
    "合成事项：较早创建",
  ]);
  await expect(page.getByRole("region", { name: "已完成", exact: true }).getByRole("listitem").locator(".todo-t")).toHaveText([
    "合成事项：较晚完成",
    "合成事项：较早完成",
  ]);
  await expect.poll(async () => (await readRecords(page)).inboxItems).toEqual(inbox);
  await expect.poll(async () => (await readRecords(page)).reminders).toEqual(reminders);
});
