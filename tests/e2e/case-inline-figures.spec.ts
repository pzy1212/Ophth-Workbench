import { expect, test } from "@playwright/test";
import { dailyEntries, mockDailyLearning } from "./helpers/daily-fixture";

test("Case 配图紧随对应检查和随访，原图缩放与对比仍可用", { tag: ["@desktop", "@mobile"] }, async ({ page, context }, testInfo) => {
  await page.setViewportSize({ width: testInfo.project.name === "mobile" ? 390 : 1440, height: 1000 });
  await mockDailyLearning(context);
  const base = dailyEntries.find((entry) => entry.kind === "case")!;
  const entry = structuredClone(base);
  entry.figures = [1, 2].map((number) => ({ ...base.figures[0]!, id: `synthetic-inline-${number}`, figureNumber: `Figure ${number}`, caption: `合成${number === 1 ? "初诊检查" : "随访复查"}图注`, assetKey: String(number).repeat(64) }));
  entry.sections[0] = { key: "eye-examination", title: "眼科检查", items: [{ text: "初诊检查的合成线索见 Figure 1。", evidenceIds: ["synthetic-evidence"] }] };
  entry.sections[1] = { key: "follow-up", title: "随访与转归", items: [{ text: "随访复查的合成变化见 Figure 2。", evidenceIds: ["synthetic-evidence"] }] };
  entry.sections[2] = { key: "imaging", title: "多模态影像", items: [{ text: "合成多模态影像所见见 Figure 1A。", evidenceIds: ["synthetic-evidence"] }] };
  await context.route(`**/api/sync/learning/${entry.id}`, (route) => route.fulfill({ json: entry }));
  await page.goto(`/cases/daily/${entry.id}`);
  for (const [key, number] of [["eye-examination", 1], ["follow-up", 2], ["imaging", 1]] as const) {
    const section = page.locator(`#daily-section-${key}`);
    const image = section.getByRole("img", { name: `Figure ${number}原文配图`, exact: true });
    await expect(image).toBeVisible();
    await expect.poll(() => image.evaluate((node: HTMLImageElement) => node.complete && node.naturalWidth > 0)).toBe(true);
    const imageBox = (await image.boundingBox())!;
    // 正文在小节的 .body 里，配图紧跟在对应的那段文字后面。
    const textBox = (await section.locator(".body > p").first().boundingBox())!;
    expect(imageBox.y).toBeGreaterThanOrEqual(textBox.y + textBox.height);
    expect(imageBox.y - textBox.y - textBox.height).toBeLessThan(60);
    const figure = section.getByRole("figure", { name: `Figure ${number} 讲解配图` });
    await expect(figure.getByText("Synthetic fixture license", { exact: true })).toBeVisible();
    await expect(figure.locator("figcaption")).toContainText(entry.figures[number - 1]!.caption);
  }
  await expect(page.locator("#daily-figures img")).toHaveCount(0);
  const followUp = page.locator("#daily-section-follow-up");
  await followUp.getByRole("button", { name: "查看Figure 2原图" }).dblclick();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("img", { name: "左侧 Figure 2", exact: true })).toBeVisible();
  await dialog.getByLabel("左侧 Figure 2，滚轮缩放，放大后可拖动，方向键平移").hover();
  await page.mouse.wheel(0, -200);
  if (testInfo.project.name === "desktop") await expect(dialog.locator("output").first()).toHaveText("149%");
  else await expect.poll(async () => Number.parseFloat(await dialog.locator("output").first().innerText())).toBeGreaterThan(100);
  await page.keyboard.press("Escape");
  await expect(followUp.getByRole("button", { name: "查看Figure 2原图" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await followUp.getByRole("button", { name: "对比图像" }).click();
  await expect(dialog.getByRole("img")).toHaveCount(2);
  await page.keyboard.press("Escape");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
  await followUp.screenshot({ path: testInfo.outputPath(`inline-${testInfo.project.name}.png`) });
});
