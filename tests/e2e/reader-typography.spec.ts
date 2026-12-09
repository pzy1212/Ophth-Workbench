import { expect, test } from "@playwright/test";
import { dailyEntries, mockDailyLearning } from "./helpers/daily-fixture";

for (const kind of ["case", "lesson"] as const) {
  test(`${kind} 阅读页正文、列表、目录随大屏放大且窄屏可读`, { tag: ["@desktop", "@mobile"] }, async ({ page, context }, testInfo) => {
    await page.clock.setFixedTime(new Date("2026-09-13T10:00:00+08:00"));
    await mockDailyLearning(context);
    const entry = dailyEntries.find((item) => item.kind === kind)!;
    const revised = { ...entry, sections: entry.sections.map((section, index) => index === 1 ? { key: "treatment", title: "治疗", items: [
      { text: "合成处理一：这一段用于核对正文和列表字号一致。", evidenceIds: ["synthetic-evidence"] },
      { text: "合成处理二：保留完整内容和证据链接。", evidenceIds: ["synthetic-evidence"] },
    ] } : section) };
    await context.route(`**/api/sync/learning/${entry.id}`, (route) => route.fulfill({ json: revised }));
    await page.goto(`/${kind === "case" ? "cases" : "learn"}/daily/${entry.id}`);
    await expect(page.getByRole("heading", { name: entry.title, level: 1 })).toBeVisible();
    const article = page.getByRole("article", { name: "每日文献正文" });
    for (const width of testInfo.project.name === "mobile" ? [390, 320] : [1440, 2552]) {
      await page.setViewportSize({ width, height: 1000 });
      await page.evaluate(() => document.fonts.ready);
      const size = (selector: string) => page.locator(selector).first().evaluate((element) => parseFloat(getComputedStyle(element).fontSize));
      const prose = await article.locator("p").first().evaluate((element) => parseFloat(getComputedStyle(element).fontSize));
      const list = await article.locator("li").first().evaluate((element) => parseFloat(getComputedStyle(element).fontSize));
      expect(prose).toBeGreaterThanOrEqual(width >= 1600 ? 21 : width >= 1280 ? 20 : 16);
      expect(list).toBeCloseTo(prose, 1);
      expect(await size('[data-learning-reader] header .lead')).toBeGreaterThanOrEqual(prose - .1);
      expect(await size('[data-learning-reader] header .en')).toBeGreaterThanOrEqual(prose - .1);
      expect(await size('[data-learning-reader] aside nav a')).toBeGreaterThanOrEqual(width >= 1600 ? 17 : width >= 1280 ? 16 : 14);
      // 大屏阅读区用满正文宽度；标题旁边是“我的阅读”卡片，所以只检查整个阅读区。
      if (width >= 1600) {
        expect(await page.locator('[data-learning-reader]').evaluate((element) => element.getBoundingClientRect().width)).toBeGreaterThanOrEqual(1500);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
    }
    await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
    await page.screenshot({ path: testInfo.outputPath(`reader-${kind}-${testInfo.project.name}.png`) });
    await article.locator("li").first().scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath(`reader-${kind}-body-${testInfo.project.name}.png`) });
  });
}
