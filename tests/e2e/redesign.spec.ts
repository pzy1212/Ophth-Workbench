import { expect, test } from "@playwright/test";
import { inboxItems } from "@ophth-workbench/shared";

import { dailyEntries, mockDailyLearning } from "./helpers/daily-fixture";

test("首页按 Case/Learn、日程/项目、Todo/病房、保存与备份的顺序排列", { tag: "@desktop" }, async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");

  const caseHeading = page.getByRole("heading", { name: "Case", exact: true });
  const learnHeading = page.getByRole("heading", { name: "Learn", exact: true });
  await expect(caseHeading).toBeInViewport({ ratio: 1 });
  await expect(learnHeading).toBeInViewport({ ratio: 1 });

  // Retain the document heading for assistive technology without a visual masthead.
  const pageHeading = page.getByRole("heading", { level: 1 });
  await expect(pageHeading).toHaveCount(1);
  const pageHeadingBox = await pageHeading.boundingBox();
  expect(pageHeadingBox).not.toBeNull();
  expect(pageHeadingBox!.width * pageHeadingBox!.height).toBeLessThanOrEqual(4);
  for (const label of ["THE DAILY WORKBENCH", "01 / 病例精读", "02 / 今日学习", "今日工作记录", "今天的进展"]) {
    await expect(page.getByText(label, { exact: true })).toHaveCount(0);
  }

  // 模块按区域名找（标题里还带着计数）；比较各卡片的位置。
  const top = async (name: string) => {
    const region = page.getByRole("region", { name, exact: true });
    await expect(region).toBeVisible();
    return (await region.boundingBox())!;
  };
  const caseBox = await top("Case");
  const learnBox = await top("Learn");
  expect(caseBox.y).toBeLessThan(120);
  expect(Math.abs(caseBox.y - learnBox.y)).toBeLessThan(4);
  expect(learnBox.x).toBeGreaterThan(caseBox.x);
  const rows = [["日程安排", "项目与论文"], ["Todo List", "近期收病人"]] as const;
  let previousY = caseBox.y;
  for (const [left, right] of rows) {
    const leftBox = await top(left);
    const rightBox = await top(right);
    expect(leftBox.y, `${left} 应在上一行之后`).toBeGreaterThan(previousY + 40);
    expect(Math.abs(leftBox.y - rightBox.y), `${left} 与 ${right} 同一行`).toBeLessThan(4);
    expect(rightBox.x).toBeGreaterThan(leftBox.x);
    previousY = leftBox.y;
  }
  const sync = page.getByRole("region", { name: "保存与备份", exact: true });
  expect((await sync.boundingBox())!.y).toBeGreaterThan(previousY);
  // 首屏露出第二行模块的标题。
  for (const name of ["日程安排", "项目与论文"]) {
    await expect(page.getByRole("region", { name, exact: true }).getByRole("heading", { level: 2 })).toBeInViewport({ ratio: 1 });
  }
});

test("首页不把历史收件箱示例当成今天的工作", { tag: "@desktop" }, async ({ page }) => {
  await page.clock.setFixedTime(new Date("2030-01-01T10:00:00+08:00"));
  await page.addInitScript((historicalInbox) => {
    localStorage.setItem("ophth-workbench:v1", JSON.stringify({
      version: 1, inboxItems: historicalInbox, projects: [], reminders: [], wardEncounters: [],
      calendarEvents: [], readingRecords: [], personalEntries: [], auditEvents: [],
    }));
  }, inboxItems);
  await page.goto("/");
  await expect(page.getByRole("region", { name: "Todo List", exact: true })).toContainText("0 项未完成");
  await expect(page.getByRole("region", { name: "日程安排", exact: true })).toContainText("今天没有定时日程");
  for (const item of inboxItems) await expect(page.getByText(item.content, { exact: false })).toHaveCount(0);
});

test("本机保存失败显示提示并可重试保存当前编辑", { tag: "@desktop" }, async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("region", { name: "Case", exact: true })).toBeVisible();
  await page.evaluate(() => {
    const originalSetItem = Storage.prototype.setItem;
    let failNext = true;
    Storage.prototype.setItem = function (key: string, value: string) {
      if (key === "ophth-workbench:v1" && failNext) {
        failNext = false;
        throw new DOMException("Synthetic quota failure", "QuotaExceededError");
      }
      return originalSetItem.call(this, key, value);
    };
  });
  const title = "合成验证：保存失败后重试";
  const todo = page.getByRole("region", { name: "Todo List", exact: true });
  await todo.getByLabel("新建提醒事项", { exact: true }).fill(title);
  await todo.getByRole("button", { name: "添加提醒事项", exact: true }).click();
  await expect(todo.getByText(title, { exact: true })).toBeVisible();
  await expect(page.getByRole("alert", { name: "本机保存状态" })).toContainText("更改尚未保存到浏览器");
  await page.getByRole("button", { name: "重试保存", exact: true }).click();
  await expect(page.getByRole("alert", { name: "本机保存状态" })).toHaveCount(0);
  await page.reload();
  await expect(page.getByText(title, { exact: true })).toBeVisible();
});

test("手机导航与记录快捷键保留焦点恢复", { tag: "@mobile" }, async ({ page }) => {
  await page.goto("/");
  const menuTrigger = page.getByRole("navigation", { name: "主导航" }).getByRole("button", { name: "更多", exact: true });
  await expect(page.getByRole("banner", { name: "页面栏" }).locator("time")).toHaveCount(0);
  await expect(page.getByRole("banner", { name: "页面栏" })).toContainText("眼科工作台");
  await menuTrigger.click();
  const menu = page.getByRole("dialog", { name: "全部导航", exact: true });
  await expect(menu).toBeVisible();
  await expect(menu.getByRole("button", { name: "关闭导航", exact: true })).toBeFocused();
  await menu.getByRole("button", { name: "关闭导航", exact: true }).press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(menuTrigger).toBeFocused();
  await menuTrigger.press("c");
  const capture = page.getByRole("dialog", { name: "快速记录", exact: true });
  await expect(capture).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(capture).toHaveCount(0);
  await expect(menuTrigger).toBeFocused();
});


test("个人工作台不展示顶部工具、标语或重复录入提醒", { tag: "@desktop" }, async ({ page, context }) => {
  await page.clock.setFixedTime(new Date("2026-09-12T10:00:00+08:00"));
  await mockDailyLearning(context);
  await page.goto("/");
  const topbar = page.getByRole("banner", { name: "页面栏" });
  await expect(topbar).toHaveCount(0);
  await expect(topbar.getByRole("button")).toHaveCount(0);
  await expect(topbar.getByRole("link")).toHaveCount(0);
  await expect(page.getByText("让所学有所积累，", { exact: false })).toHaveCount(0);
  await expect(page.getByText("LEARN. CONNECT. ADVANCE.", { exact: true })).toHaveCount(0);
  // 停靠栏只有图标（名称在悬停提示里），不放品牌、分组名、标语或日期。
  const dock = page.getByRole("navigation", { name: "主导航" });
  await expect(dock.getByRole("link")).toHaveCount(10);
  for (const text of ["眼科工作台", "WORKSPACE", "个人眼科工作台", "WORKSPACE · 工作空间"]) await expect(dock.getByText(text, { exact: true })).toHaveCount(0);
  await expect(dock.locator("time")).toHaveCount(0);
  await expect(page.getByRole("complementary", { name: "主导航" })).toHaveCount(0);

  const cases = page.getByRole("region", { name: "Case", exact: true });
  await expect(cases.getByText(/待复核|已复核|需更新/)).toHaveCount(0);
  await expect(cases).toContainText("更新");

  const lesson = page.getByRole("region", { name: "Learn", exact: true });
  await expect(lesson.getByText(/待复核|已复核/)).toHaveCount(0);
  await expect(lesson).toContainText("更新");
  for (const route of [
    "/learn", `/learn/daily/${dailyEntries[2]!.id}`,
    "/cases", `/cases/daily/${dailyEntries[0]!.id}`, `/cases/daily/${dailyEntries[1]!.id}`,
  ]) {
    await page.goto(route);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByText(/待复核|已复核|可逐项复核/)).toHaveCount(0);
  }

  await page.goto("/inbox");
  await page.getByRole("button", { name: "新增记录" }).click();
  const inbox = page.getByRole("dialog", { name: "新增记录" });
  await expect(inbox.getByLabel("内容")).toBeVisible();
  await expect(inbox.getByText(/不要粘贴|患者身份信息|原始病历/)).toHaveCount(0);
  await expect(inbox.getByLabel("内容")).not.toHaveAttribute("aria-describedby", "inbox-content-hint");
  await page.keyboard.press("Escape");
  await page.keyboard.press("c");
  const capture = page.getByRole("dialog", { name: "快速记录" });
  await expect(capture).toBeVisible();
  await expect(capture.getByText(/请勿录入|患者身份信息|原始病历/)).toHaveCount(0);
  await expect(capture.getByLabel("内容")).not.toHaveAttribute("aria-describedby", "quick-capture-hint");
  await page.keyboard.press("Escape");

  await page.goto("/ward");
  await page.getByRole("button", { name: "快速录入" }).click();
  const ward = page.getByRole("dialog", { name: "快速录入工作量" });
  await expect(ward.getByLabel("简短备注")).toHaveAttribute("placeholder", "补充当天的工作记录（可选）");
});
