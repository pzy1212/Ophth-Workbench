import { expect, test, type Page } from "@playwright/test";
import type { CalendarEvent } from "@ophth-workbench/shared";

const storageKey = "ophth-workbench:v1";
const syntheticEvent = {
  id: "calendar-e2e-lifecycle",
  title: "合成日程：研究讨论",
  type: "schedule",
  status: "scheduled",
  startsAt: "2026-09-12T18:30:45.123Z",
  endsAt: "2026-09-12T19:30:55.456Z",
  allDay: false,
  location: "合成研究室 A",
  note: "合成讨论记录",
  linkedEntityId: "project-synthetic-calendar",
  recurrence: "每月",
  isDeadline: false,
} as const satisfies CalendarEvent;

async function seedCalendar(page: Page, calendarEvents: readonly CalendarEvent[]) {
  await page.clock.setFixedTime(new Date("2026-09-13T10:00:00+08:00"));
  await page.addInitScript(({ key, events }) => {
    if (localStorage.getItem(key)) return;
    localStorage.setItem(key, JSON.stringify({
      version: 1, inboxItems: [], projects: [], reminders: [], wardEncounters: [], calendarEvents: events, auditEvents: [],
    }));
  }, { key: storageKey, events: calendarEvents });
}

/** 统计卡上的数值（读屏读到的完整数字）。 */
function kpi(page: Page, label: string) {
  return page.locator(".kpi").filter({ has: page.locator(".k", { hasText: new RegExp(`^${label}$`) }) }).locator(".v .vh");
}

/** “日程范围”胶囊：展开后选一项。 */
async function agendaFilter(page: Page, label: "接下来" | "截止事项" | "全部") {
  const capsule = page.getByRole("group", { name: "日程范围", exact: true });
  await capsule.getByRole("button", { name: /^日程范围：/ }).click();
  await capsule.getByRole("option", { name: new RegExp(`^${label} `) }).click();
  await expect(capsule.getByRole("button", { name: new RegExp(`^日程范围：${label} `) })).toHaveAttribute("aria-expanded", "false");
}

async function storedEvent(page: Page, id: string) {
  return page.evaluate(({ key, eventId }) => {
    const snapshot = JSON.parse(localStorage.getItem(key) ?? "null") as { calendarEvents: CalendarEvent[] } | null;
    return snapshot?.calendarEvents.find((event) => event.id === eventId) ?? null;
  }, { key: storageKey, eventId: id });
}

test("日程编辑、状态和删除撤销保留完整记录", { tag: "@desktop" }, async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await seedCalendar(page, [syntheticEvent]);
  await page.goto("/calendar");
  await expect(page.getByRole("region", { name: "9/13 起的安排", exact: true })).toBeVisible();
  await expect(kpi(page, "今天")).toHaveText("1");
  const editButton = page.getByRole("button", { name: `编辑：${syntheticEvent.title}`, exact: true });
  await editButton.click();
  const dialog = page.getByRole("dialog", { name: "编辑日程事件" });
  await expect(dialog.getByLabel("事件名称")).toBeFocused();
  await expect(dialog.getByLabel(/^日期/)).toHaveValue("2026-09-13");
  await expect(dialog.getByLabel("时间", { exact: true })).toHaveValue("02:30");
  await dialog.getByRole("button", { name: "关闭编辑事件" }).focus();
  await page.keyboard.press("Shift+Tab");
  await expect(dialog.getByRole("button", { name: "保存更改" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(editButton).toBeFocused();

  await editButton.click();
  const titleOnly = "合成日程：标题更新保留原时间";
  await dialog.getByLabel("事件名称").fill(titleOnly);
  await dialog.getByRole("button", { name: "保存更改" }).click();
  expect(await storedEvent(page, syntheticEvent.id)).toMatchObject({
    title: titleOnly, startsAt: syntheticEvent.startsAt, endsAt: syntheticEvent.endsAt,
  });
  await page.getByRole("button", { name: `编辑：${titleOnly}`, exact: true }).click();
  const title = "合成日程：返修截止";
  await dialog.getByLabel("事件名称").fill(title);
  await dialog.getByLabel("事件类型").selectOption("revision-countdown");
  await dialog.getByLabel("时间", { exact: true }).fill("15:45");
  await dialog.getByLabel("地点").fill("合成研究室 B");
  await dialog.getByRole("button", { name: "保存更改" }).click();
  await expect(dialog).toHaveCount(0);
  const edited = await storedEvent(page, syntheticEvent.id);
  expect(edited).toMatchObject({
    id: syntheticEvent.id, title, type: "revision-countdown", isDeadline: true, location: "合成研究室 B",
    note: syntheticEvent.note, linkedEntityId: syntheticEvent.linkedEntityId, recurrence: syntheticEvent.recurrence,
  });
  expect(Date.parse(edited?.startsAt ?? "")).toBe(Date.parse("2026-09-13T15:45:00+08:00"));
  let row = page.getByRole("listitem").filter({ has: page.getByRole("heading", { name: title, exact: true }) });
  await expect(row).toContainText("截止");
  await row.getByRole("button", { name: `完成：${title}`, exact: true }).click();
  await expect(row).toHaveAttribute("data-status", "done");
  await expect(row.getByText("截止", { exact: true })).toHaveCount(0);
  await expect(kpi(page, "今天")).toHaveText("0");
  await expect(kpi(page, "未来 7 天")).toHaveText("0");
  await agendaFilter(page, "截止事项");
  await expect(page.getByText("这个范围没有日程")).toBeVisible();
  await agendaFilter(page, "全部");
  await row.getByRole("button", { name: `重新安排：${title}`, exact: true }).click();
  await row.getByRole("button", { name: `取消日程：${title}`, exact: true }).click();
  await expect(row).toHaveAttribute("data-status", "cancelled");
  await page.reload();
  await agendaFilter(page, "全部");
  row = page.getByRole("listitem").filter({ has: page.getByRole("heading", { name: title, exact: true }) });
  await expect(row).toHaveAttribute("data-status", "cancelled");
  const beforeDelete = await storedEvent(page, syntheticEvent.id);
  const deleteButton = row.getByRole("button", { name: `删除：${title}`, exact: true });
  await deleteButton.click();
  const confirmation = page.getByRole("dialog", { name: "删除日程事件" });
  await expect(confirmation).toContainText(title);
  await expect(confirmation.getByRole("button", { name: "保留事件" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(deleteButton).toBeFocused();
  expect(await storedEvent(page, syntheticEvent.id)).toEqual(beforeDelete);
  await deleteButton.click();
  await confirmation.getByRole("button", { name: "确认删除", exact: true }).click();
  await expect(row).toHaveCount(0);
  expect(await storedEvent(page, syntheticEvent.id)).toBeNull();
  const undo = page.getByRole("button", { name: "撤销", exact: true });
  await expect(undo).toBeFocused();
  await undo.press("Enter");
  await expect(row).toHaveAttribute("data-status", "cancelled");
  expect(await storedEvent(page, syntheticEvent.id)).toEqual(beforeDelete);
  await expect(row.getByRole("button", { name: `编辑：${title}`, exact: true })).toBeFocused();
  await row.getByRole("button", { name: `重新安排：${title}`, exact: true }).click();
  await page.goto("/");
  await expect(page.getByRole("region", { name: "日程安排", exact: true })).toContainText(title);
});

test("手机可新增历史和远期日程，长文本与对话框不溢出", { tag: "@mobile" }, async ({ page }) => {
  await seedCalendar(page, []);
  await page.goto("/calendar");
  const addButton = page.getByRole("button", { name: "新增事件", exact: true });
  await addButton.click();
  const dialog = page.getByRole("dialog", { name: "新增日程事件" });
  await dialog.getByRole("button", { name: "保存事件", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("请填写事件名称");
  await dialog.getByLabel("事件名称").fill("合成历史学习安排");
  await dialog.getByLabel(/^日期/).fill("2025-02-03");
  await dialog.getByRole("button", { name: "保存事件", exact: true }).click();
  await expect(page.getByRole("heading", { name: "合成历史学习安排", exact: true })).toBeVisible();
  await expect(page.getByLabel("查看日期", { exact: true })).toHaveValue("2025-02-03");
  await expect(page.getByText("全天", { exact: true })).toBeVisible();

  const longTitle = `合成远期日程${"A".repeat(130)}`;
  await addButton.click();
  await expect(dialog.getByLabel("事件名称")).toHaveValue("");
  await dialog.getByLabel("事件名称").fill(longTitle);
  await dialog.getByLabel(/^日期/).fill("2030-12-30");
  await dialog.getByLabel("地点").fill(`合成地点${"B".repeat(140)}`);
  await dialog.getByRole("button", { name: "保存事件", exact: true }).click();
  await expect(page.getByRole("heading", { name: longTitle, exact: true })).toBeVisible();
  await page.reload();
  await page.getByLabel("查看日期", { exact: true }).fill("2025-02-03");
  await expect(page.getByRole("heading", { name: "合成历史学习安排", exact: true })).toBeVisible();
  await page.getByLabel("查看日期", { exact: true }).fill("2030-12-30");
  await expect(page.getByRole("heading", { name: longTitle, exact: true })).toBeVisible();
  await page.setViewportSize({ width: 320, height: 780 });
  const overflow = await page.evaluate(() => Math.max(document.body.scrollWidth, document.documentElement.scrollWidth) - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  await page.getByRole("button", { name: `编辑：${longTitle}`, exact: true }).click();
  const editDialog = page.getByRole("dialog", { name: "编辑日程事件" });
  await expect(editDialog).toBeVisible();
  const bounds = await editDialog.boundingBox();
  expect(bounds).not.toBeNull();
  expect(bounds!.x).toBeGreaterThanOrEqual(0);
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(321);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: `编辑：${longTitle}`, exact: true })).toBeFocused();
});
