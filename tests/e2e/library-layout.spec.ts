import { expect, test, type Locator, type Page } from "@playwright/test";
import { isDailyLearningEntry, isDailyLearningResponse } from "@ophth-workbench/shared";

import { dailyEntries, mockDailyLearning } from "./helpers/daily-fixture";

const summary = "合成测试摘要：本条材料仅用于验证阅读目录的版式，不包含真实患者信息。内容依次介绍虚构的就诊背景、检查线索、影像描述、诊疗经过与随访记录，展示较长中文段落在不同屏幕宽度下的换行效果。阅读时可以先从左侧标题和日期定位主题，再查看右侧摘要，进入详情后核对每条记录对应的合成来源。所有人物、数值与情境均为界面测试而构造，不能用于临床判断。末尾继续保留完整文字，用于确认手机窄屏不会截断摘要，侧栏收起后新增空间也能被正文充分利用。";
const catalogEntries = dailyEntries.map((entry) => ({
  ...entry,
  title: `${entry.title}：结合病史线索、影像记录与随访资料逐步回到来源证据`,
  summary,
}));

const libraries = [
  { path: "/cases", kind: "case", heading: "病例精读", region: "每日病例" },
  { path: "/learn", kind: "lesson", heading: "疾病学习", region: "每日疾病学习" },
] as const;

async function boundsOf(locator: Locator) {
  await expect(locator).toBeVisible();
  const box = await locator.boundingBox();
  expect(box).not.toBeNull();
  return box!;
}

async function expectNoHorizontalOverflow(page: Page) {
  const dimensions = await page.evaluate(() => ({
    content: Math.max(document.body.scrollWidth, document.documentElement.scrollWidth),
    viewport: document.documentElement.clientWidth,
  }));
  expect(dimensions.content).toBeLessThanOrEqual(dimensions.viewport + 1);
}

async function captureLibraryViewport(page: Page, path: string) {
  await page.screenshot({ path });
}

async function expectFullText(locator: Locator) {
  const dimensions = await locator.evaluate((element) => ({
    width: element.clientWidth,
    scrollWidth: element.scrollWidth,
    height: element.clientHeight,
    scrollHeight: element.scrollHeight,
  }));
  expect(dimensions.scrollWidth, "文字不能横向截断或撑出条目").toBeLessThanOrEqual(dimensions.width + 1);
  expect(dimensions.scrollHeight, "标题与摘要必须完整展示，不能限制行数").toBeLessThanOrEqual(dimensions.height + 1);
}

/** 大屏：目录页用满正文宽度（两侧留白不超过 64px），卡片按列排开，标题与摘要完整显示。 */
async function expectDesktopLibrary(page: Page, library: Locator, columns: number) {
  const [main, root, catalog] = await Promise.all([
    boundsOf(page.locator("#main-content")),
    boundsOf(page.locator("[data-learning-library-page]")),
    boundsOf(library),
  ]);
  const leftMargin = root.x - main.x;
  const rightMargin = main.x + main.width - root.x - root.width;
  expect(leftMargin).toBeGreaterThanOrEqual(0);
  expect(leftMargin, "目录左侧不能保留大块空白").toBeLessThanOrEqual(64);
  expect(rightMargin).toBeGreaterThanOrEqual(-1);
  expect(rightMargin, "目录右侧不能保留大块空白").toBeLessThanOrEqual(64);
  expect(Math.abs(catalog.x - root.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(catalog.width - root.width)).toBeLessThanOrEqual(1);

  const cards = await library.getByRole("listitem").all();
  const tops = new Set<number>();
  for (const card of cards) {
    const title = card.getByRole("heading", { level: 3 });
    const abstract = card.locator(".sum");
    const [titleBox, summaryBox, cardBox] = await Promise.all([boundsOf(title), boundsOf(abstract), boundsOf(card)]);
    tops.add(Math.round(cardBox.y));
    expect(summaryBox.y, "摘要在标题下方").toBeGreaterThanOrEqual(titleBox.y + titleBox.height - 1);
    expect(summaryBox.x + summaryBox.width).toBeLessThanOrEqual(cardBox.x + cardBox.width + 1);
    await expect(abstract).toHaveText(summary);
    await expectFullText(title);
    await expectFullText(abstract);
  }
  // 合成目录只有 1–2 期，同一行并排；每张卡的宽度不超过一列。
  expect(tops.size).toBe(1);
  const cardWidth = (await boundsOf(library.getByRole("listitem").first())).width;
  expect(cardWidth).toBeLessThanOrEqual(catalog.width / columns + 1);
  await expectNoHorizontalOverflow(page);
  return catalog.width;
}

test.beforeEach(async ({ context, page }) => {
  await mockDailyLearning(context);
  await page.clock.setFixedTime(new Date("2026-09-12T10:00:00+08:00"));
  // Only this spec uses longer synthetic copy; shared fixtures remain unchanged.
  const catalog = {
    configured: true,
    run: null,
    schedule: { intervalDays: 2, anchorDate: "2026-09-12", issueDate: "2026-09-12", nextUpdateDate: "2026-09-14" },
    entries: catalogEntries.map(({ id, kind, date, title, englishTitle, specialty, summary, vocabulary }) => ({
      id, kind, date, title, englishTitle, specialty, summary, vocabulary,
    })),
  };
  if (!isDailyLearningResponse(catalog) || !catalogEntries.every(isDailyLearningEntry)) {
    throw new Error("Synthetic library layout fixtures violate the shared contract");
  }
  await context.route("**/api/sync/learning", async (route) => {
    if (route.request().method() !== "GET") throw new Error("Unexpected catalog mutation");
    await route.fulfill({ json: catalog });
  });
  for (const entry of catalogEntries) {
    await context.route(`**/api/sync/learning/${entry.id}`, async (route) => {
      if (route.request().method() !== "GET") throw new Error("Unexpected entry mutation");
      await route.fulfill({ json: entry });
    });
  }
});

for (const { path, kind, heading, region } of libraries) {
  test(`${heading}目录在大屏用满正文宽度并完整显示摘要`, { tag: "@desktop" }, async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 2552, height: 1288 });
    await page.goto(path);
    await expect(page.getByRole("heading", { name: heading, exact: true, level: 1 })).toBeVisible();
    const library = page.getByRole("region", { name: region, exact: true });
    const entries = catalogEntries.filter((entry) => entry.kind === kind);
    await expect(library.getByRole("listitem")).toHaveCount(entries.length);
    await page.evaluate(() => document.fonts.ready);

    // 2327 CSS pixels approximates the supplied large-screen view at 110% zoom.
    let previous = Infinity;
    for (const [width, columns] of [[2552, 4], [2327, 4], [1440, 3]] as const) {
      await page.setViewportSize({ width, height: width === 1440 ? 1000 : 1288 });
      const catalogWidth = await expectDesktopLibrary(page, library, columns);
      expect(catalogWidth, "更宽的窗口应给目录更多宽度").toBeLessThanOrEqual(previous);
      previous = catalogWidth;
      await captureLibraryViewport(page, testInfo.outputPath(`library-${kind}-${width}.png`));
    }

    const entry = entries[0]!;
    await library.getByRole("link", { name: entry.title, exact: true }).click();
    await expect(page).toHaveURL(`${path}/daily/${entry.id}`);
    await expect(page.getByRole("heading", { name: entry.title, exact: true, level: 1 })).toBeVisible();
    await expect(page.locator("[data-learning-reader]")).toBeVisible();
    await expect(page.locator("[data-learning-library-page]")).toHaveCount(0);
    await expectNoHorizontalOverflow(page);
  });

  test(`${heading}目录在手机保持单栏且全部文字可以阅读`, { tag: "@mobile" }, async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(path);
    const library = page.getByRole("region", { name: region, exact: true });
    const entries = catalogEntries.filter((entry) => entry.kind === kind);
    await expect(library.getByRole("listitem")).toHaveCount(entries.length);
    await page.evaluate(() => document.fonts.ready);

    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      for (const row of await library.getByRole("listitem").all()) {
        const title = row.getByRole("heading", { level: 3 });
        const abstract = row.locator(".sum");
        await title.evaluate((element) => element.scrollIntoView({ block: "center", behavior: "instant" }));
        await expect(title).toBeInViewport({ ratio: 1 });
        const titleBox = await boundsOf(title);
        await abstract.evaluate((element) => element.scrollIntoView({ block: "center", behavior: "instant" }));
        await expect(abstract).toBeInViewport({ ratio: 1 });
        const summaryBox = await boundsOf(abstract);
        // Account for scroll changes when comparing document-space positions.
        const stacked = await row.evaluate((element) => {
          const heading = element.querySelector("h3")!.getBoundingClientRect();
          const paragraph = element.querySelector(".sum")!.getBoundingClientRect();
          return { gap: paragraph.top - heading.bottom, leftDifference: Math.abs(paragraph.left - heading.left) };
        });
        expect(stacked.gap, "窄屏摘要应排列在标题下方").toBeGreaterThanOrEqual(0);
        expect(stacked.leftDifference).toBeLessThanOrEqual(1);
        expect(Math.abs(titleBox.width - summaryBox.width)).toBeLessThanOrEqual(1);
        expect(summaryBox.x).toBeGreaterThanOrEqual(0);
        expect(summaryBox.x + summaryBox.width).toBeLessThanOrEqual(width + 1);
        await expect(abstract).toHaveText(summary);
        await expectFullText(title);
        await expectFullText(abstract);
      }
      await expectNoHorizontalOverflow(page);
      await library.getByRole("listitem").first().evaluate((element) => element.scrollIntoView({ block: "center", behavior: "instant" }));
      await captureLibraryViewport(page, testInfo.outputPath(`library-${kind}-${width}-mobile.png`));
    }

    const entry = entries[0]!;
    await library.getByRole("link", { name: entry.title, exact: true }).click();
    await expect(page).toHaveURL(`${path}/daily/${entry.id}`);
    await expect(page.getByRole("heading", { name: entry.title, exact: true, level: 1 })).toBeVisible();
    await expect(page.locator("[data-learning-reader]")).toBeVisible();
    await expectNoHorizontalOverflow(page);
  });
}

test("从首页右上角打开全部目录，检索往期文献并清空关键词", { tag: ["@desktop", "@mobile"] }, async ({ page, context }, testInfo) => {
  const mobile = testInfo.project.name === "mobile";
  await page.setViewportSize(mobile ? { width: 320, height: 800 } : { width: 1920, height: 1080 });
  await page.addInitScript((palette) => localStorage.setItem("ophth-workbench:appearance:v1", JSON.stringify({ palette })), mobile ? "night" : "spectrum");
  const archive = libraries.flatMap(({ kind }) => {
    const example = catalogEntries.find((entry) => entry.kind === kind)!;
    return Array.from({ length: 7 }, (_, index) => {
      const date = `2026-09-${String(11 - index).padStart(2, "0")}`;
      return {
        ...example,
        id: `daily-${kind}-${date}-abcdef123456`,
        date,
        title: `合成往期${kind === "case" ? "病例" : "主题"} ${index + 1}`,
        summary: index === 6 ? "合成往期摘要含独有检索线索。" : summary,
      };
    });
  });
  const entries = [...catalogEntries, ...archive].map(({ id, kind, date, title, englishTitle, specialty, summary, vocabulary }) => ({
    id, kind, date, title, englishTitle, specialty, summary, vocabulary,
  }));
  const catalog = { configured: true, run: null, entries };
  expect(isDailyLearningResponse(catalog)).toBe(true);
  await context.route("**/api/sync/learning", (route) => route.fulfill({ json: catalog }));

  for (const { path, kind, region } of libraries) {
    const isCase = kind === "case";
    await page.goto("/");
    const card = page.getByRole("region", { name: isCase ? "Case" : "Learn", exact: true });
    const shortcut = card.locator("header").getByRole("link", { name: isCase ? "查看全部病例" : "查看全部主题" });
    const [cardBox, shortcutBox] = await Promise.all([boundsOf(card), boundsOf(shortcut)]);
    expect(cardBox.x + cardBox.width - shortcutBox.x - shortcutBox.width).toBeLessThan(32);
    if (mobile) await shortcut.click();
    else await shortcut.press("Enter");
    await expect(page).toHaveURL(`${path}?view=all`);

    const library = page.getByRole("region", { name: region, exact: true });
    const entryCount = entries.filter((entry) => entry.kind === kind).length;
    await expect(library.getByRole("listitem")).toHaveCount(entryCount);
    const search = page.getByRole("searchbox", { name: isCase ? "检索病例" : "检索疾病", exact: true });
    await expect(search).toBeInViewport();
    await search.fill("ＳＹＮＴＨＥＴＩＣ 独有检索线索");
    await expect(library.getByRole("listitem")).toHaveCount(1);
    await expect(library.getByRole("heading", { name: isCase ? "合成往期病例 7" : "合成往期主题 7", exact: true })).toBeVisible();
    await search.fill("无匹配的合成关键词");
    await expect(library.getByRole("status")).toHaveText("没有匹配的文献");
    await page.getByRole("button", { name: "清空关键词", exact: true }).click();
    await expect(search).toBeFocused();
    await expect(search).toHaveValue("");
    await expect(library.getByRole("listitem")).toHaveCount(entryCount);
    await expectNoHorizontalOverflow(page);
    await captureLibraryViewport(page, testInfo.outputPath(`library-search-${kind}.png`));
  }
});
