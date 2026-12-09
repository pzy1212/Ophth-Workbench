import { expect, test } from "@playwright/test";
import { dailyEntries, mockDailyLearning } from "./helpers/daily-fixture";

test("Case 诊断逐步缩窄，鉴别与治疗分点且保留证据链接", { tag: ["@desktop", "@mobile"] }, async ({ page, context }, testInfo) => {
  await page.clock.setFixedTime(new Date("2026-09-13T10:00:00+08:00"));
  await mockDailyLearning(context);
  const original = dailyEntries.find((entry) => entry.kind === "case")!;
  const evidenceIds = ["synthetic-evidence"];
  const entry = { ...original, sections: original.sections.map((section, index) => index === 0 ? {
    key: "diagnostic-timeline", title: "诊断思路", items: ["确认问题", "解剖定位", "区分机制", "关键检查", "收窄结论"].map((label) => ({ text: `${label}：合成病例线索与教学推理。`, evidenceIds })),
  } : index === 1 ? {
    key: "differential", title: "鉴别诊断", items: [1, 2, 3].map((number) => ({ text: `合成鉴别${number}\n相似点：合成共同表现。\n不支持或仍待核实：合成已记录证据与未报告检查。`, evidenceIds })),
  } : index === 2 ? {
    key: "treatment", title: "治疗", items: ["初始处理", "过程调整", "后续维持"].map((label) => ({ text: `${label}：合成病例实际处理和时间。`, evidenceIds })),
  } : section) };
  await context.route(`**/api/sync/learning/${entry.id}`, (route) => route.fulfill({ json: entry }));
  await page.goto(`/cases/daily/${entry.id}`);
  await expect(page.getByRole("heading", { name: entry.title, level: 1 })).toBeVisible();
  const diagnosis = page.locator("#daily-section-diagnostic-timeline");
  await expect(diagnosis.locator("ol > li")).toHaveCount(5);
  const differential = page.locator("#daily-section-differential");
  await expect(differential.locator("ul > li")).toHaveCount(3);
  await expect(differential).toContainText("相似点");
  await expect(differential).toContainText("不支持或仍待核实");
  const treatment = page.locator("#daily-section-treatment");
  await expect(treatment.locator("ul > li")).toHaveCount(3);
  await treatment.getByRole("link", { name: "查看证据 1" }).first().click();
  await expect(page.locator("#daily-evidence-1")).toBeInViewport();
  for (const width of testInfo.project.name === "mobile" ? [390, 320] : [1440, 2552]) {
    await page.setViewportSize({ width, height: 1000 });
    await treatment.scrollIntoViewIfNeeded();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
    expect(await treatment.locator("li").last().evaluate((element) => getComputedStyle(element).webkitLineClamp)).toBe("none");
  }
  await diagnosis.scrollIntoViewIfNeeded();
  await page.screenshot({ path: testInfo.outputPath(`case-reasoning-${testInfo.project.name}.png`), fullPage: true });
});
