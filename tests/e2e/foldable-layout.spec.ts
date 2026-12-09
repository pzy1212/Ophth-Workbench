import { expect, test, type Locator, type Page } from "@playwright/test";

import { dailyEntries, mockDailyLearning } from "./helpers/daily-fixture";

// Safari 27.1 small viewport heights, in CSS pixels. The split window is on the
// inner display, but it has nearly the same usable width as the outer display.
const outerPortrait = { width: 382, height: 580 };
const outerLandscape = { width: 594, height: 368 };
const innerPortrait = { width: 669, height: 867 };
const innerLandscape = { width: 951, height: 585 };
const splitWindow = { width: 385, height: 571 };
const tallPhone = { width: 390, height: 844 };

async function bounds(locator: Locator) {
  await expect(locator).toBeVisible();
  return (await locator.boundingBox())!;
}

async function expectFitsWidth(page: Page, width: number) {
  const measured = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    content: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth),
  }));
  expect(measured.viewport).toBe(width);
  expect(measured.content).toBeLessThanOrEqual(width + 1);
}

test.beforeEach(async ({ page, context }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await mockDailyLearning(context);
  await page.clock.setFixedTime(new Date("2026-09-12T10:00:00+08:00"));
});

test("横屏首页和内页的标题随页面滚走，竖屏吸顶", { tag: "@mobile" }, async ({ page }) => {
  await page.setViewportSize(outerLandscape);
  await page.goto("/");
  const header = page.getByRole("banner", { name: "页面栏" });
  await expect(header).toHaveText("眼科工作台");

  for (const viewport of [outerLandscape, innerLandscape]) {
    await page.setViewportSize(viewport);
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await expect(header).toBeInViewport();
    await page.evaluate(() => window.scrollTo({ top: 160, behavior: "instant" }));
    await expect(header).not.toBeInViewport();
  }

  await page.setViewportSize(innerPortrait);
  await page.evaluate(() => window.scrollTo({ top: 160, behavior: "instant" }));
  await expect(header).toHaveCSS("position", "sticky");
  await expect(header).toBeInViewport();

  await page.setViewportSize(innerLandscape);
  await page.getByRole("navigation", { name: "主导航" }).getByRole("link", { name: "Settings" }).click();
  await expect(header).toHaveText("设置");
  await expect(header).toBeInViewport();
  await page.evaluate(() => window.scrollTo({ top: 160, behavior: "instant" }));
  await expect(header).not.toBeInViewport();
  await page.setViewportSize(innerPortrait);
  await expect(header).toHaveCSS("position", "sticky");
  await expect(header).toBeInViewport();
});

test("横屏底部菜单宽度可调并保留点击空间", { tag: "@mobile" }, async ({ page }) => {
  await page.setViewportSize(innerLandscape);
  await page.goto("/settings");
  const slider = page.getByRole("slider", { name: "横屏菜单宽度", exact: true });
  const dock = page.getByRole("navigation", { name: "主导航" });
  const width = async () => (await bounds(dock)).width;
  const availableWidth = innerLandscape.width - 24;

  await expect(slider).toHaveValue("67");
  await expect(dock).toHaveCSS("flex-direction", "row");
  const defaultWidth = await width();
  expect(defaultWidth).toBeCloseTo(availableWidth * 0.67, 0);
  await slider.press("End");
  expect(await width()).toBeCloseTo(availableWidth, 0);
  await slider.press("Home");
  await expect(slider).toHaveValue("50");
  expect(await width()).toBeLessThan(defaultWidth);
  const dockBox = await bounds(dock);
  for (const link of await dock.getByRole("link").all()) {
    const box = await bounds(link);
    expect(box.width).toBeGreaterThanOrEqual(44 - 0.001);
    expect(box.height).toBeGreaterThanOrEqual(44 - 0.001);
    expect(box.x + box.width).toBeLessThanOrEqual(dockBox.x + dockBox.width);
  }

  await page.reload();
  await expect(slider).toHaveValue("50");
  expect(await width()).toBeCloseTo(dockBox.width, 0);
  await page.setViewportSize(innerPortrait);
  await expect(dock).toHaveCSS("flex-direction", "row");
  expect(await width()).toBeCloseTo(innerPortrait.width - 24, 0);
  await page.setViewportSize({ width: 800, height: 530 });
  const compactWidth = await width();
  await expect(dock).toHaveCSS("flex-direction", "row");
  const more = dock.getByRole("button", { name: "更多" });
  await more.click();
  const sheet = page.getByRole("dialog", { name: "全部导航" });
  await expect(sheet.getByRole("link", { name: "Settings" })).toBeVisible();
  await expect(sheet.getByRole("link", { name: "Inbox" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await slider.press("End");
  expect(await width()).toBeGreaterThan(compactWidth);
  await page.getByRole("button", { name: "恢复横屏菜单宽度默认值" }).click();
  await expect(slider).toHaveValue("67");
  await page.setViewportSize(innerLandscape);
  expect(await width()).toBeCloseTo(defaultWidth, 0);
});

test("首页随折叠、旋转和分屏排列模块，大号手机导航仍可操作", { tag: "@mobile" }, async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("ophth-workbench:appearance:v1", JSON.stringify({ dockSize: 140 })));
  await page.setViewportSize(outerPortrait);
  await page.goto("/");
  const region = (name: string) => page.getByRole("region", { name, exact: true });
  await expect(region("Case").getByRole("heading", { level: 3 })).toHaveCount(2);
  const dock = page.getByRole("navigation", { name: "主导航" });
  const more = dock.getByRole("button", { name: "更多", exact: true });

  for (const [viewport, expanded] of [
    [outerPortrait, false], [outerLandscape, false], [innerPortrait, true],
    [innerLandscape, true], [tallPhone, false], [splitWindow, false],
  ] as const) {
    await page.setViewportSize(viewport);
    await expectFitsWidth(page, viewport.width);
    const dockBox = await bounds(dock);
    for (const [leftName, rightName] of [["Case", "Learn"], ["日程安排", "项目与论文"], ["Todo List", "近期收病人"]] as const) {
      const left = await bounds(region(leftName));
      const right = await bounds(region(rightName));
      if (expanded) {
        expect(Math.abs(left.y - right.y)).toBeLessThanOrEqual(1);
        expect(right.x).toBeGreaterThan(left.x + left.width);
      } else {
        expect(Math.abs(left.x - right.x)).toBeLessThanOrEqual(1);
        expect(right.y).toBeGreaterThanOrEqual(left.y + left.height);
      }
    }
    expect(dockBox.x).toBeGreaterThanOrEqual(0);
    expect(dockBox.x + dockBox.width).toBeLessThanOrEqual(viewport.width + 1);
    expect(dockBox.y).toBeGreaterThanOrEqual(0);
    expect(dockBox.y + dockBox.height).toBeLessThanOrEqual(viewport.height + 1);
    expect(dockBox.width).toBeGreaterThan(dockBox.height);
    expect(Math.abs(dockBox.x + dockBox.width / 2 - viewport.width / 2)).toBeLessThanOrEqual(1);
    expect(dockBox.y).toBeGreaterThan(viewport.height / 2);
    if (expanded) {
      await expect(dock.getByRole("link")).toHaveCount(9);
      await expect(dock.getByRole("link", { name: "Inbox" })).toHaveCount(0);
      await expect(more).toBeHidden();
    } else {
      await expect(dock.getByRole("link")).toHaveCount(4);
      await expect(more).toBeVisible();
    }
    await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }));
    const footer = await bounds(region("保存与备份"));
    expect(footer.y + footer.height).toBeLessThanOrEqual(dockBox.y + 1);
    const controls = dock.getByRole("link").or(dock.getByRole("button"));
    for (const control of await controls.all()) {
      const box = await bounds(control);
      // WebKit 的变换后坐标可能把恰好 44px 的尺寸舍入为 43.99998px。
      expect(box.width).toBeGreaterThanOrEqual(44 - 0.001);
      expect(box.height).toBeGreaterThanOrEqual(44 - 0.001);
      expect(box.x).toBeGreaterThanOrEqual(dockBox.x - 1);
      expect(box.x + box.width).toBeLessThanOrEqual(dockBox.x + dockBox.width + 1);
      expect(box.y).toBeGreaterThanOrEqual(dockBox.y - 1);
      expect(box.y + box.height).toBeLessThanOrEqual(dockBox.y + dockBox.height + 1);
      expect(await control.evaluate((element) => {
        const rect = element.getBoundingClientRect();
        return element.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
      })).toBe(true);
    }
  }

  await more.click();
  const sheet = page.getByRole("dialog", { name: "全部导航" });
  await expect(sheet).toBeVisible();
  await sheet.getByRole("link", { name: "Inbox" }).focus();
  await page.setViewportSize(innerLandscape);
  await expect(sheet).toBeHidden();
  await expect(dock.getByRole("link", { name: "Today" })).toBeFocused();

  await page.setViewportSize(splitWindow);
  await more.click();
  await sheet.getByRole("link", { name: "Review", exact: true }).focus();
  await page.setViewportSize(innerPortrait);
  await expect(sheet).toBeHidden();
  const review = dock.getByRole("link", { name: "Review", exact: true });
  await expect(review).toBeFocused();
  await review.press("Enter");
  await expect(page).toHaveURL(/\/review$/);
});

test("病例阅读在折叠时保留草稿，展开后从列表切换到另一篇", { tag: "@mobile" }, async ({ page }) => {
  const [first, second] = dailyEntries.filter(({ kind }) => kind === "case");
  if (!first || !second) throw new Error("折叠屏测试需要两篇合成病例");
  await page.setViewportSize(outerPortrait);
  await page.goto("/");
  await page.getByRole("region", { name: "Case", exact: true }).getByRole("link", { name: first.title, exact: true }).click();
  const currentHeading = page.getByRole("heading", { name: first.title, level: 1 });
  const list = page.getByRole("navigation", { name: "病例列表", exact: true });
  await expect(currentHeading).toBeVisible();
  await expect(list).toBeHidden();

  await page.setViewportSize(innerLandscape);
  const listBox = await bounds(list);
  expect(listBox.x + listBox.width).toBeLessThanOrEqual((await bounds(currentHeading)).x + 1);
  await expect(list.getByRole("link", { name: first.title, exact: true })).toHaveAttribute("aria-current", "page");
  await expectFitsWidth(page, innerLandscape.width);
  const passage = page.getByRole("article", { name: "每日文献正文" }).getByText(/^合成学习记录 4：/);
  await passage.evaluate(async (element) => {
    await document.fonts.ready;
    const box = element.getBoundingClientRect();
    window.scrollBy({ top: box.top + box.height / 2 - window.innerHeight / 4, behavior: "instant" });
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  });
  await expect(passage).toBeInViewport({ ratio: 0.75 });
  await page.setViewportSize(outerPortrait);
  await expect(list).toBeHidden();
  await expect(passage).toBeInViewport({ ratio: 0.75 });
  await page.setViewportSize(innerLandscape);
  await expect(list).toBeVisible();
  await expect(passage).toBeInViewport({ ratio: 0.75 });

  await page.getByRole("button", { name: "添加笔记", exact: true }).click();
  const draft = page.getByRole("textbox", { name: "个人笔记", exact: true });
  const text = "合成测试：核对病例图像与原文描述";
  await draft.fill(text);

  await page.setViewportSize(splitWindow);
  await expect(list).toBeHidden();
  await expect(currentHeading).toBeVisible();
  await expect(draft).toHaveValue(text);
  await expect(draft).toBeFocused();
  await expectFitsWidth(page, splitWindow.width);
  await page.setViewportSize(innerLandscape);
  await expect(draft).toHaveValue(text);
  await list.getByRole("link", { name: second.title, exact: true }).click();
  await expect(page.getByRole("heading", { name: second.title, level: 1 })).toBeVisible();
  await expect(list.getByRole("link", { name: second.title, exact: true })).toHaveAttribute("aria-current", "page");
});
