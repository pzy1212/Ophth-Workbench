import { expect, test, type Page } from "@playwright/test";

async function seedEmptyWorkbench(page: Page) {
  await page.addInitScript(() => {
    const key = "ophth-workbench:v1";
    if (localStorage.getItem(key)) return;
    localStorage.setItem(key, JSON.stringify({
      version: 1, inboxItems: [], projects: [], reminders: [], wardEncounters: [],
      calendarEvents: [], readingRecords: [], personalEntries: [], auditEvents: [],
    }));
  });
}

test("Ward 保存今天记录后跨午夜跟随，翻到历史范围保存后保持固定", { tag: ["@desktop", "@mobile"] }, async ({ page }, testInfo) => {
  // 周日深夜：过了午夜就是新的一周，能直接看出范围是否跟随今天。
  await page.clock.install({ time: new Date("2026-09-13T23:30:00+08:00") });
  await seedEmptyWorkbench(page);
  await page.goto("/ward");
  const capsule = page.getByRole("group", { name: "统计范围", exact: true });
  const range = capsule.getByRole("button", { name: /^统计范围：/ });
  await expect(range).toHaveAccessibleName("统计范围：本周 9/7 – 9/13");
  await page.getByRole("button", { name: "快速录入", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "快速录入工作量" });
  await expect(dialog.getByLabel(/^日期/)).toHaveValue("2026-09-13");
  await dialog.getByLabel(/^患者姓名/).fill("模拟患者 MIDNIGHT-001");
  await dialog.getByLabel(/^主要诊断/).fill("合成日期跟随验证");
  await dialog.getByRole("radiogroup", { name: "工作角色" }).getByText("管床", { exact: true }).click();
  await dialog.getByRole("button", { name: "保存记录", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("region", { name: /^记录/ }).getByText("模拟患者 MIDNIGHT-001", { exact: true })).toBeVisible();

  await page.clock.pauseAt(new Date("2026-09-13T23:59:59+08:00"));
  await page.clock.runFor(1_000);
  await expect(range).toHaveAccessibleName("统计范围：本周 9/14 – 9/20");
  await expect(page.getByText("这个范围还没有记录")).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath(`ward-midnight-${testInfo.project.name}.png`), fullPage: true });

  await capsule.getByRole("button", { name: "上一段", exact: true }).click();
  await expect(range).toHaveAccessibleName("统计范围：上周 9/7 – 9/13");
  await page.getByRole("button", { name: "编辑记录", exact: true }).click();
  const editor = page.getByRole("dialog", { name: "编辑工作量记录" });
  await editor.getByLabel("简短备注").fill("合成历史记录修订");
  await editor.getByRole("button", { name: "保存记录", exact: true }).click();
  await expect(editor).toHaveCount(0);
  await page.clock.fastForward(86_400_000);
  await expect(range).toHaveAccessibleName("统计范围：上周 9/7 – 9/13");
  await expect(page.getByText("合成历史记录修订", { exact: true })).toBeVisible();

  // 再选一次“本周”回到今天所在的一段，并继续跟随日期。
  await range.click();
  await capsule.getByRole("option", { name: /^本周 / }).click();
  await expect(range).toHaveAccessibleName("统计范围：本周 9/14 – 9/20");
  await page.clock.fastForward(7 * 86_400_000);
  await expect(range).toHaveAccessibleName("统计范围：本周 9/21 – 9/27");
});

test("Calendar 拒绝越界年份后仍可查看日期和新增日程", { tag: ["@desktop", "@mobile"] }, async ({ page }) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.clock.setFixedTime(new Date("2026-09-12T10:00:00+08:00"));
  await seedEmptyWorkbench(page);
  await page.goto("/calendar");
  const datePicker = page.getByLabel("查看日期", { exact: true });
  await datePicker.fill("2026-09-13");
  await datePicker.fill("10000-01-01");
  await expect(datePicker).toHaveValue("2026-09-13");
  await expect(page.getByRole("heading", { name: "日程", exact: true })).toBeVisible();
  await datePicker.fill("2026-09-12");
  await expect(datePicker).toHaveValue("2026-09-12");
  await datePicker.fill("");
  await expect(page.getByRole("button", { name: "显示所有日期", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "新增事件", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "新增日程事件" })).toBeVisible();
  expect(pageErrors).toEqual([]);
});
