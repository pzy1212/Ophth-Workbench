import { expect, test, type Locator, type Page } from "@playwright/test";

import { mockDailyLearning } from "./helpers/daily-fixture";

const desktopSizes = [
  { width: 1440, height: 1000 },
  { width: 1920, height: 1080 },
  { width: 2552, height: 1288 },
];

async function boundsOf(locator: Locator) {
  await expect(locator).toBeVisible();
  const bounds = await locator.boundingBox();
  expect(bounds).not.toBeNull();
  return bounds!;
}

async function expectNoHorizontalOverflow(page: Page) {
  const dimensions = await page.evaluate(() => ({
    content: Math.max(document.body.scrollWidth, document.documentElement.scrollWidth),
    viewport: document.documentElement.clientWidth,
  }));
  expect(dimensions.content).toBeLessThanOrEqual(dimensions.viewport + 1);
}

test.beforeEach(async ({ page, context }) => {
  // Published content is mocked explicitly; the production workspace starts empty.
  await mockDailyLearning(context);
  await page.clock.setFixedTime(new Date("2026-09-12T10:00:00+08:00"));
});

test("首页在 2K 桌面保持可读字号且不横向溢出", { tag: "@desktop" }, async ({ page }) => {
  await page.setViewportSize(desktopSizes.at(-1)!);
  await page.goto("/");

  const caseTitle = page.getByRole("region", { name: "Case", exact: true }).getByRole("heading", { level: 3 }).first();
  const learnText = page.getByRole("region", { name: "Learn", exact: true }).getByRole("tabpanel").locator(".lx-text p, .lx-text li").first();
  await expect(caseTitle).toBeInViewport({ ratio: 1 });
  await expect(learnText).toBeVisible();
  const fontOf = (locator: Locator) => locator.evaluate((element) => parseFloat(getComputedStyle(element).fontSize));
  // 光谱在 2200px 以上根字号为 18px：卡片标题约 19px，正文约 17px，词汇约 14.6px。
  expect(await fontOf(caseTitle)).toBeGreaterThanOrEqual(19);
  expect(await fontOf(learnText)).toBeGreaterThanOrEqual(16.5);
  const vocabulary = page.getByRole("region", { name: "病例词汇", exact: true }).getByRole("listitem").first();
  expect(await fontOf(vocabulary.locator("b"))).toBeGreaterThanOrEqual(14);
  await expectNoHorizontalOverflow(page);
});

test("宽屏首页三行两列对齐，左右保留适量边距", { tag: "@desktop" }, async ({ page }) => {
  await page.goto("/");
  const region = (name: string) => page.getByRole("region", { name, exact: true });
  const rows = [["Case", "Learn"], ["日程安排", "项目与论文"], ["Todo List", "近期收病人"]] as const;
  for (const viewport of desktopSizes) {
    await page.setViewportSize(viewport);
    const boxes = await Promise.all(rows.map(async ([left, right]) => [await boundsOf(region(left)), await boundsOf(region(right))] as const));
    const [first] = boxes;
    const viewportWidth = await page.locator("html").evaluate((element) => element.clientWidth);
    const leftGutter = first![0].x;
    const rightGutter = viewportWidth - (first![1].x + first![1].width);
    expect(leftGutter, `${viewport.width}px 左侧边距`).toBeGreaterThanOrEqual(24);
    expect(leftGutter, `${viewport.width}px 左侧边距`).toBeLessThanOrEqual(viewport.width * 0.03);
    expect(Math.abs(leftGutter - rightGutter), `${viewport.width}px 左右边距对称`).toBeLessThanOrEqual(1);
    for (const [index, [left, right]] of boxes.entries()) {
      expect(Math.abs(left.y - right.y), `第 ${index + 1} 行左右顶边对齐`).toBeLessThanOrEqual(1);
      expect(Math.abs(left.height - right.height), `第 ${index + 1} 行左右等高`).toBeLessThanOrEqual(1);
      expect(Math.abs(left.x - first![0].x), "左列对齐").toBeLessThanOrEqual(1);
      expect(Math.abs(right.x + right.width - (first![1].x + first![1].width)), "右列对齐").toBeLessThanOrEqual(1);
      const gap = right.x - (left.x + left.width);
      expect(gap).toBeGreaterThan(8);
      expect(gap).toBeLessThanOrEqual(24);
      if (index > 0) expect(left.y).toBeGreaterThanOrEqual(boxes[index - 1]![0].y + boxes[index - 1]![0].height);
    }
    const sync = await boundsOf(region("保存与备份"));
    expect(Math.abs(sync.x - first![0].x)).toBeLessThanOrEqual(1);
    expect(Math.abs(sync.x + sync.width - (first![1].x + first![1].width))).toBeLessThanOrEqual(1);
    expect(sync.y).toBeGreaterThanOrEqual(boxes[2]![0].y + boxes[2]![0].height);
    await expectNoHorizontalOverflow(page);
  }
});
