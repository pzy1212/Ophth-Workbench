import { expect, test, type Page } from "@playwright/test";
import { wardEncounters } from "@ophth-workbench/shared";

import { dailyEntries, mockDailyLearning } from "./helpers/daily-fixture";

/** 合成病房记录：放在 2026-09-12 所在的一周，首页“近期收病人”与详情都有内容。 */
async function seedWard(page: Page) {
  await page.addInitScript((records) => {
    if (localStorage.getItem("ophth-workbench:v1")) return;
    localStorage.setItem("ophth-workbench:v1", JSON.stringify({
      version: 1, inboxItems: [], projects: [], reminders: [], calendarEvents: [], readingRecords: [], personalEntries: [], auditEvents: [],
      wardEncounters: records.map((record, index) => ({ ...record, id: `ward-home-detail-${index}`, date: `2026-09-${String(8 + (index % 4)).padStart(2, "0")}` })),
    }));
  }, wardEncounters.slice(0, 4));
}

async function openHome(page: Page, context: Parameters<typeof mockDailyLearning>[0], reducedMotion: "reduce" | "no-preference" = "no-preference") {
  await page.emulateMedia({ reducedMotion });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.clock.setFixedTime(new Date("2026-09-12T10:00:00+08:00"));
  await mockDailyLearning(context);
  await seedWard(page);
  await page.goto("/");
  await expect(page.getByRole("region", { name: "Case", exact: true }).getByRole("link", { name: dailyEntries[0]!.title }).first()).toBeVisible();
}

const panel = (page: Page, label: string) => page.getByRole("region", { name: `${label}详情`, exact: true });

test("首页模块原地展开为可操作详情，缩略条切换，Esc 收回并归还焦点", { tag: "@desktop" }, async ({ page, context }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
  await openHome(page, context);

  const wardCard = page.getByRole("region", { name: "近期收病人", exact: true });
  const expand = wardCard.getByRole("button", { name: "展开近期收病人", exact: true });
  await expand.click();
  const wardPanel = panel(page, "近期收病人");
  await expect(wardPanel).toBeVisible();
  await expect(wardPanel.getByRole("heading", { level: 1, name: "病房工作量" })).toBeVisible();
  await expect(wardPanel).toBeFocused();
  await expect(page.locator("html")).toHaveClass(/is-detail/);
  await expect(page.getByRole("navigation", { name: "主导航" })).toHaveClass(/is-away/);
  const strip = page.getByRole("toolbar", { name: "其他模块", exact: true });
  await expect(strip.getByRole("button")).toHaveCount(5);
  await expect(strip.getByRole("button", { name: "切换到近期收病人" })).toHaveCount(0);

  // 详情可以直接操作：打开录入表单，Esc 先关表单，再关详情。
  await wardPanel.getByRole("button", { name: "快速录入", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "快速录入工作量", exact: true });
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(wardPanel).toBeVisible();

  await strip.getByRole("button", { name: "切换到日程安排", exact: true }).click();
  const calendarPanel = panel(page, "日程安排");
  await expect(calendarPanel.getByRole("heading", { level: 1, name: "日程" })).toBeVisible();
  await expect(page.getByRole("region", { name: /详情$/ })).toHaveCount(1);
  await expect(strip.getByRole("button", { name: "切换到近期收病人", exact: true })).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(page.getByRole("region", { name: /详情$/ })).toHaveCount(0);
  await expect(strip).toHaveCount(0);
  await expect(page.locator("html")).not.toHaveClass(/is-detail/);
  await expect(page.getByRole("navigation", { name: "主导航" })).not.toHaveClass(/is-away/);
  await expect(page.getByRole("region", { name: "日程安排", exact: true }).getByRole("button", { name: "展开日程安排", exact: true })).toBeFocused();
  await expect(page.locator("body > .flyer")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("详情里的阅读链接在面板内打开，返回回到库，打开页面进入完整路由", { tag: "@desktop" }, async ({ page, context }) => {
  await openHome(page, context);
  await page.getByRole("region", { name: "Case", exact: true }).getByRole("button", { name: "展开Case", exact: true }).click();
  const casePanel = panel(page, "Case");
  await expect(casePanel.getByRole("heading", { level: 1, name: "病例精读" })).toBeVisible();
  await casePanel.getByRole("link", { name: dailyEntries[0]!.title, exact: true }).first().click();
  await expect(casePanel.getByRole("heading", { level: 1, name: dailyEntries[0]!.title })).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
  await casePanel.getByRole("button", { name: "返回", exact: true }).click();
  await expect(casePanel.getByRole("heading", { level: 1, name: dailyEntries[0]!.title })).toHaveCount(0);
  await expect(casePanel.getByRole("heading", { level: 1, name: "病例精读" })).toBeVisible();
  await casePanel.getByRole("link", { name: "打开页面", exact: true }).click();
  await expect(page).toHaveURL(/\/cases$/);
  await expect(page.getByRole("heading", { level: 1, name: "病例精读" })).toBeVisible();
  await expect(page.locator("html")).not.toHaveClass(/is-detail/);
});

test("卡片里的链接照常跳转，键盘可展开，关闭按钮可用", { tag: "@desktop" }, async ({ page, context }) => {
  await openHome(page, context);
  const todo = page.getByRole("region", { name: "Todo List", exact: true });
  await todo.getByRole("button", { name: "展开Todo List", exact: true }).focus();
  await page.keyboard.press("Enter");
  const todoPanel = panel(page, "Todo List");
  await expect(todoPanel.getByRole("heading", { level: 1, name: "Todo List" })).toBeVisible();
  await todoPanel.getByRole("button", { name: "关闭Todo List详情", exact: true }).click();
  await expect(todoPanel).toHaveCount(0);

  await page.getByRole("region", { name: "近期收病人", exact: true }).getByRole("link", { name: /病房/ }).click();
  await expect(page).toHaveURL(/\/ward$/);
  await expect(page.getByRole("region", { name: /详情$/ })).toHaveCount(0);
});

test("减少动态效果时展开与收起直接完成", { tag: "@desktop" }, async ({ page, context }) => {
  await openHome(page, context, "reduce");
  await page.getByRole("region", { name: "项目与论文", exact: true }).getByRole("button", { name: "展开项目与论文", exact: true }).click();
  const projectPanel = panel(page, "项目与论文");
  await expect(projectPanel.getByRole("heading", { level: 1, name: "项目" })).toBeVisible({ timeout: 300 });
  await expect(page.locator("body > .flyer")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(projectPanel).toHaveCount(0, { timeout: 300 });
  await expect(page.locator("html")).not.toHaveClass(/is-detail/);
});
