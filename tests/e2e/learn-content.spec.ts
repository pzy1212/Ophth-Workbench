import { expect, test } from "@playwright/test";
import { mockDailyLearning } from "./helpers/daily-fixture";

test("Learn 完整分点显示并可读到末尾，页签切换不挤动 Case", { tag: ["@desktop", "@mobile"] }, async ({ page, context }, testInfo) => {
  const tail = "合成最后一项完整终点。";
  const long = Array.from({ length: 6 }, (_, index) => `合成要点${index + 1}：${"合成正文用于验证超过两行后仍完整显示并且不出现省略。".repeat(4)}${index === 5 ? tail : ""}`);
  await page.clock.setFixedTime(new Date("2026-09-13T10:00:00+08:00"));
  await page.addInitScript((palette) => localStorage.setItem("ophth-workbench:appearance:v1", JSON.stringify({ palette })), testInfo.project.name === "mobile" ? "night" : "spectrum");
  await mockDailyLearning(context, { recognition: long, diagnosis: long.map((item, index) => `${index + 1}. ${item}`), differential: long.map((item) => `${item}\n相似点：合成共同表现。\n不支持或区分依据：合成条件性鉴别。`), treatment: long });
  await page.goto("/");
  const learn = page.getByRole("region", { name: "Learn", exact: true });
  const cases = page.getByRole("region", { name: "Case", exact: true });
  const bounds = () => cases.evaluate((element) => ({ top: element.getBoundingClientRect().top + scrollY, height: element.getBoundingClientRect().height }));
  for (const width of testInfo.project.name === "mobile" ? [390, 320] : [1440, 2552]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.evaluate(() => document.fonts.ready);
    const before = await bounds();
    for (const name of ["概述", "诊断思路", "鉴别诊断", "治疗"]) {
      await learn.getByRole("tab", { name, exact: true }).click();
      const panel = learn.getByRole("tabpanel");
      await panel.scrollIntoViewIfNeeded();
      await expect(panel).toContainText(tail);
      if (name !== "概述") {
        await expect(panel.getByRole("listitem")).toHaveCount(6);
        expect(await panel.getByRole("list").evaluate((element) => element.tagName)).toBe(name === "诊断思路" ? "OL" : "UL");
        if (name === "诊断思路") await expect(panel.getByRole("listitem").first()).toHaveText(long[0]!);
      }
      const paragraph = name === "概述" ? panel.locator("p").last() : panel.getByRole("listitem").last();
      expect(await paragraph.evaluate((element) => getComputedStyle(element).webkitLineClamp)).toBe("none");
      await panel.evaluate((element) => { element.scrollTop = element.scrollHeight; });
      await expect(paragraph).toBeInViewport();
      const after = await bounds();
      expect(Math.abs(after.top - before.top)).toBeLessThanOrEqual(1);
      expect(Math.abs(after.height - before.height)).toBeLessThanOrEqual(1);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
  }
  await page.evaluate(() => scrollTo(0, 0));
  await page.screenshot({ path: testInfo.outputPath(`learn-full-text-${testInfo.project.name}.png`), fullPage: true });
});
