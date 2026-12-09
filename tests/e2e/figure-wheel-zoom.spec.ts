import { expect, test } from "@playwright/test";
import { dailyEntries, mockDailyLearning } from "./helpers/daily-fixture";

for (const kind of ["case", "lesson"] as const) {
  test(`${kind} 双击原图后滚轮以鼠标位置缩放，页面保持不动`, { tag: "@desktop" }, async ({ page, context }, testInfo) => {
    await mockDailyLearning(context);
    const entry = dailyEntries.find((item) => item.kind === kind)!;
    await page.goto(`/${kind === "case" ? "cases" : "learn"}/daily/${entry.id}`);
    const film = page.getByRole("button", { name: kind === "case" ? "查看合成图 1原图" : "选择合成图 1", exact: true });
    await film.dblclick();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toHaveAccessibleName("原文图像");
    const canvas = dialog.getByLabel("左侧 合成图 1，滚轮缩放，放大后可拖动，方向键平移");
    await expect(canvas.getByRole("img")).toBeVisible();
    const rect = (await canvas.boundingBox())!;
    const mouse = { x: Math.round(rect.x + rect.width * .7), y: Math.round(rect.y + rect.height * .6) };
    const before = await page.evaluate(() => ({ y: scrollY, scale: visualViewport?.scale }));
    const dialogTop = await dialog.evaluate((element) => element.scrollTop);
    await page.mouse.move(mouse.x, mouse.y);
    await page.mouse.wheel(0, -200);
    await expect(dialog.locator("output").first()).toHaveText("149%");
    const transform = await canvas.locator(":scope > div").evaluate((element) => new DOMMatrix(getComputedStyle(element).transform).toJSON());
    const x = mouse.x - rect.x - rect.width / 2, y = mouse.y - rect.y - rect.height / 2;
    expect(transform.m41 + x * transform.m11).toBeCloseTo(x, 1);
    expect(transform.m42 + y * transform.m22).toBeCloseTo(y, 1);
    expect(await page.evaluate(() => ({ y: scrollY, scale: visualViewport?.scale }))).toEqual(before);
    expect(await dialog.evaluate((element) => element.scrollTop)).toBe(dialogTop);
    await page.mouse.wheel(0, 300);
    await expect(dialog.locator("output").first()).toHaveText("100%");
    for (let index = 0; index < 3; index += 1) await page.mouse.wheel(0, -300);
    await expect(dialog.locator("output").first()).toHaveText("400%");
    await dialog.getByRole("button", { name: "重置 左侧 合成图 1" }).click();
    if (kind === "lesson") {
      await dialog.getByLabel("并排对比").check();
      const right = dialog.getByLabel("右侧 合成图 2，滚轮缩放，放大后可拖动，方向键平移");
      await right.hover(); await page.mouse.wheel(0, -200);
      await expect(dialog.locator("output").nth(1)).toHaveText("149%");
      await expect(dialog.locator("output").first()).toHaveText("100%");
    }
    await page.screenshot({ path: testInfo.outputPath(`wheel-${kind}.png`) });
    await dialog.getByRole("button", { name: "关闭图像" }).click();
    await expect(dialog).toBeHidden();
  });
}
