import { expect, test } from "@playwright/test";
import { isSubmissionsResponse, type SubmissionsResponse } from "../../apps/web/src/lib/submissions-contract";
import { mockDailyLearning } from "./helpers/daily-fixture";

test("首页页签高度稳定且多篇论文紧凑显示", { tag: ["@desktop", "@mobile"] }, async ({ page, context }, testInfo) => {
  await page.setViewportSize({ width: testInfo.project.name === "mobile" ? 390 : 1440, height: 1000 });
  await page.clock.setFixedTime(new Date("2026-09-13T10:00:00+08:00"));
  await mockDailyLearning(context);
  const checkedAt = "2026-09-13T02:00:00Z";
  const submissions: SubmissionsResponse = {
    configured: true, service: { online: true, heartbeatAt: checkedAt },
    providers: [{
      id: "bmmb", label: "BMMB", platform: "snapp", loginUrl: "https://link.springernature.com/home/",
      connectionState: "connected", lastCheckedAt: checkedAt, lastSuccessAt: checkedAt, errorCode: null,
      autoRefresh: true, nextRefreshAt: "2026-09-13T08:00:00Z", activeJob: null, discoveredAt: null, discoveredItems: [],
    }],
    submissions: Array.from({ length: 8 }, (_, index) => ({
      id: `synthetic-submission-${index}`, provider: "bmmb", journalName: "BMMB",
      title: `Synthetic corneal research manuscript ${index + 1} for homepage verification`,
      manuscriptId: `SYN-2026-00${index + 1}`, projectId: null, detailUrl: null, autoFillIdentity: false, enabled: true,
      rawStatus: index === 0 ? "With Editor" : "Under Review", status: index === 0 ? "with-editor" : "under-review",
      statusDate: "2026-09-12", lastCheckedAt: checkedAt, lastSuccessAt: checkedAt, lastErrorCode: null, history: [],
    })),
    deletedSubmissions: [],
  };
  expect(isSubmissionsResponse(submissions)).toBe(true);
  await context.route("**/api/sync/submissions", (route) => route.fulfill({ json: submissions }));
  await page.goto("/");
  const cases = page.getByRole("region", { name: "Case", exact: true });
  const learn = page.getByRole("region", { name: "Learn", exact: true });
  await expect(cases.getByRole("article")).toHaveCount(2);
  await expect(cases.locator("button > img").first()).toBeVisible();
  await expect(learn.getByRole("group", { name: "原文配图", exact: true }).getByRole("img")).toHaveCount(5);
  const film = learn.getByRole("group", { name: "原文配图", exact: true });
  await expect(learn.locator("figcaption")).toContainText("合成图注 1");
  await film.getByRole("button", { name: "选择合成图 2", exact: true }).click();
  await expect(learn.locator("figcaption")).toContainText("合成图注 2");
  await film.getByRole("button", { name: "选择合成图 1", exact: true }).click();
  await expect(learn.getByText("本期更新", { exact: true })).toBeVisible();
  const cadence = "每两天更新 · 下期 2026-09-14 07:00";
  await expect(learn.getByText(cadence, { exact: true })).toBeVisible();
  await expect(cases.getByText(cadence, { exact: true })).toHaveCount(0);
  await expect(learn.getByText(/尚未就绪/)).toHaveCount(0);
  for (const image of await page.locator("main img:visible").all()) await expect.poll(() => image.evaluate((element: HTMLImageElement) => element.complete && element.naturalWidth > 0)).toBe(true);
  const progress = page.getByRole("region", { name: "项目与论文", exact: true });
  await expect(progress.getByText("with editor", { exact: true })).toBeVisible();
  await expect(progress.getByRole("listitem")).toHaveCount(8);
  await expect(page.getByRole("region", { name: "项目管理", exact: true })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "论文进度", exact: true })).toHaveCount(0);
  // 期刊名以标签显示在题名前面；链接名称仍是“期刊：题名”。
  const firstPaper = progress.getByRole("link", { name: "BMMB：Synthetic corneal research manuscript 1 for homepage verification", exact: true });
  await expect(firstPaper).toHaveText("BMMBSynthetic corneal research manuscript 1 for homepage verification");
  await expect(progress.locator('[aria-current="step"]')).toHaveCount(0);
  await expect(progress.getByRole("progressbar")).toHaveCount(0);
  await expect(page.getByRole("region", { name: "投稿状态", exact: true })).toHaveCount(0);
  const papers = progress.getByRole("list", { name: "项目与论文列表" });
  expect(await papers.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);
  await papers.getByRole("link").last().focus();
  await expect(papers.getByRole("link").last()).toBeInViewport();
  await page.evaluate(() => document.fonts.ready);
  const box = (locator: typeof cases) => locator.evaluate((element) => ({ top: element.getBoundingClientRect().top + window.scrollY, height: element.getBoundingClientRect().height }));
  for (const width of testInfo.project.name === "mobile" ? [390, 320] : [1440, 2552]) {
    await page.setViewportSize({ width, height: 1000 });
    const before = await Promise.all([box(cases), box(page.getByRole("region", { name: "病例词汇", exact: true })), box(progress), box(learn)]);
    for (const name of ["概述", "诊断思路", "影像阅片", "鉴别诊断", "治疗", "影像阅片"]) {
      await learn.getByRole("tab", { name, exact: true }).click();
      await expect(learn.getByRole("tabpanel")).toHaveCount(1);
      const after = await Promise.all([box(cases), box(page.getByRole("region", { name: "病例词汇", exact: true })), box(progress), box(learn)]);
      for (const [index, bounds] of after.entries()) {
        expect(Math.abs(bounds.top - before[index]!.top), `${width}px ${name}: section top`).toBeLessThanOrEqual(1);
        expect(Math.abs(bounds.height - before[index]!.height), `${width}px ${name}: section height`).toBeLessThanOrEqual(1);
      }
    }
    const lastCase = await box(cases.getByRole("article").last());
    const heatmap = await box(cases.getByRole("img", { name: /^近 12 周 Case 精读完成情况/ }));
    const vocabulary = cases.getByRole("region", { name: "病例词汇", exact: true });
    await expect(vocabulary.getByRole("listitem")).toHaveCount(5);
    const vocabularyBox = await box(vocabulary);
    // 病例、词汇和精读点阵按阅读顺序排列。
    expect(vocabularyBox.top - lastCase.top - lastCase.height).toBeGreaterThanOrEqual(0);
    expect(vocabularyBox.top - lastCase.top - lastCase.height).toBeLessThanOrEqual(24);
    expect(heatmap.top).toBeGreaterThan(vocabularyBox.top + vocabularyBox.height);
    if (width >= 1280) {
      const [caseBox, learnBox] = await Promise.all([box(cases), box(learn)]);
      expect(Math.abs(caseBox.top - learnBox.top)).toBeLessThanOrEqual(1);
      expect(Math.abs(caseBox.height - learnBox.height)).toBeLessThanOrEqual(1);
      expect(caseBox.height, "两张学习卡在一屏内").toBeLessThanOrEqual(width >= 2200 ? 820 : 728);
    }
    const firstRow = progress.getByRole("listitem").first();
    const rowHeight = await firstRow.evaluate((element) => element.getBoundingClientRect().height);
    expect(rowHeight).toBeLessThanOrEqual(80);
    const badge = firstRow.getByText("with editor", { exact: true });
    if (width >= 1280) {
      // 光谱的稿件标题 0.875rem、状态标签 0.75rem，随根字号放大。
      expect(await firstRow.getByRole("link").evaluate((element) => parseFloat(getComputedStyle(element).fontSize))).toBeGreaterThanOrEqual(width >= 1600 ? 15 : 14);
      expect(await badge.evaluate((element) => parseFloat(getComputedStyle(element).fontSize))).toBeGreaterThanOrEqual(width >= 1600 ? 13.5 : 12);
    }
    const [copyBox, badgeBox] = await Promise.all([box(firstRow.getByRole("link")), box(badge)]);
    expect(Math.abs((copyBox.top + copyBox.height / 2) - (badgeBox.top + badgeBox.height / 2))).toBeLessThanOrEqual(2);
  }
  await page.setViewportSize({ width: testInfo.project.name === "mobile" ? 390 : 1440, height: 1000 });
  const tab = learn.getByRole("tab", { name: "影像阅片" });
  await tab.focus(); await page.keyboard.press("ArrowRight");
  await expect(learn.getByRole("tab", { name: "鉴别诊断" })).toBeFocused();
  await page.keyboard.press("Home");
  await expect(learn.getByRole("tab", { name: "概述" })).toBeFocused();
  await tab.click();
  await learn.getByRole("button", { name: "对比图像" }).click();
  const dialog = page.getByRole("dialog", { name: "原文图像对比" });
  await expect(dialog.getByRole("img")).toHaveCount(2);
  await dialog.getByRole("button", { name: "放大 左侧 合成图 1" }).click();
  await expect(dialog.getByText("150%", { exact: true })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath(`figure-comparison-${testInfo.project.name}.png`), fullPage: true });
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  await expect(learn.getByRole("button", { name: "对比图像" })).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  await papers.evaluate((element) => { element.scrollTop = 0; });
  await page.screenshot({ path: testInfo.outputPath(`home-images-${testInfo.project.name}.png`), fullPage: true });
});
