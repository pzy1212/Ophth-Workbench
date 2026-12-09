import { expect, test, type Page } from "@playwright/test";
import { wardEncounters, type WardEncounter } from "@ophth-workbench/shared";
import { readFile } from "node:fs/promises";

const storageKey = "ophth-workbench:v1";
const record: WardEncounter = {
  ...wardEncounters[0]!,
  id: "ward-synthetic-history-001",
  patientName: "模拟患者 HISTORY-001",
  date: "2026-08-31",
  note: "合成周报备注",
  procedure: null,
};

/** 固定在 2026-09-02（周三）：“本周”就是 8/31 – 9/6，记录落在当前一段里。 */
async function seedWard(page: Page, records: WardEncounter[] = [record]) {
  await page.clock.setFixedTime(new Date("2026-09-02T10:00:00+08:00"));
  await page.addInitScript(({ key, entries }) => {
    if (window.localStorage.getItem(key)) return;
    window.localStorage.setItem(key, JSON.stringify({
      version: 1,
      projects: [],
      inboxItems: [],
      reminders: [],
      wardEncounters: entries,
      calendarEvents: [],
      auditEvents: [],
    }));
  }, { key: storageKey, entries: records });
  await page.goto("/ward");
  await expect(rangeButton(page)).toHaveAccessibleName("统计范围：本周 8/31 – 9/6");
}

function rangeButton(page: Page) {
  return page.getByRole("group", { name: "统计范围", exact: true }).getByRole("button", { name: /^统计范围：/ });
}

/** 打开统计范围胶囊选一项。 */
async function choosePeriod(page: Page, label: "今天" | "本周" | "本月" | "全年") {
  await rangeButton(page).click();
  await page.getByRole("group", { name: "统计范围", exact: true }).getByRole("option", { name: new RegExp(`^${label} `) }).click();
  await expect(rangeButton(page)).toHaveAttribute("aria-expanded", "false");
}

async function currentWardRecords(page: Page) {
  return page.evaluate((key) => {
    const snapshot = JSON.parse(window.localStorage.getItem(key) ?? "{}");
    return snapshot.wardEncounters as WardEncounter[];
  }, storageKey);
}

test("Ward 历史记录可编辑、确认删除、精确撤销并持久保留", { tag: ["@desktop", "@mobile"] }, async ({ page }, testInfo) => {
  const externalRequests: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (["http:", "https:"].includes(url.protocol) && !["localhost", "127.0.0.1"].includes(url.hostname)) {
      externalRequests.push(request.url());
    }
  });
  await seedWard(page);
  let row = page.getByRole("listitem").filter({ hasText: record.patientName });
  await expect(row).toContainText("2026-08-31");
  await row.getByRole("button", { name: "编辑记录" }).focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "编辑工作量记录" });
  await expect(dialog.getByLabel(/^患者姓名/)).toBeFocused();
  await expect(dialog.getByLabel("简短备注")).toHaveValue(record.note!);
  await dialog.getByLabel(/^日期/).fill("2026-09-06");
  await dialog.getByRole("radiogroup", { name: "工作角色" }).getByText("主刀", { exact: true }).click();
  await expect(dialog.getByRole("radio", { name: "主刀" })).toBeChecked();
  await dialog.getByLabel("手术 / 操作").fill("合成修订操作");
  await dialog.getByRole("button", { name: "保存记录" }).click();
  await expect(dialog).toBeHidden();
  await expect(row).toContainText("主刀");
  await expect(row).toContainText("合成修订操作");
  await expect(page.getByRole("status").filter({ hasText: "已保存工作量记录" })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "已保存工作量记录" })).not.toContainText(record.patientName);
  const saved = (await currentWardRecords(page))[0]!;
  expect(saved.id).toBe(record.id);
  expect(saved.createdAt).toBe(record.createdAt);
  expect(saved.date).toBe("2026-09-06");
  await page.screenshot({ path: testInfo.outputPath(`ward-history-${testInfo.project.name}.png`), fullPage: true });

  await row.getByRole("button", { name: "删除记录" }).click();
  let confirmation = row.getByRole("group", { name: "确认删除工作量记录" });
  await expect(confirmation.getByRole("button", { name: "取消", exact: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(row.getByRole("button", { name: "删除记录" })).toBeFocused();
  expect(await currentWardRecords(page)).toEqual([saved]);
  await page.keyboard.press("Enter");
  confirmation = row.getByRole("group", { name: "确认删除工作量记录" });
  await confirmation.getByRole("button", { name: "确认删除", exact: true }).click();
  await expect(row).toBeHidden();
  await expect(page.getByRole("status").filter({ hasText: "已删除工作量记录" })).not.toContainText(record.patientName);
  await expect(page.getByRole("button", { name: "撤销", exact: true })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(row).toBeVisible();
  expect(await currentWardRecords(page)).toEqual([saved]);
  await expect(row.getByRole("button", { name: "编辑记录" })).toBeFocused();

  await page.reload();
  await expect(rangeButton(page)).toHaveAccessibleName("统计范围：本周 8/31 – 9/6");
  row = page.getByRole("listitem").filter({ hasText: record.patientName });
  await expect(row).toContainText("合成修订操作");
  await expect(page.getByText("当前范围共 1 条")).toBeVisible();
  const audit = await page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? "{}").auditEvents, storageKey);
  expect(JSON.stringify(audit)).not.toContain(record.patientName);
  expect(JSON.stringify(audit)).not.toContain(record.note);
  expect(audit.map((event: { action: string }) => event.action)).toEqual(["ward.restore", "ward.delete", "ward.update"]);
  expect(externalRequests).toEqual([]);
});

test("Ward 当前范围报表仅在本地下载，完整保留中文及 CSV 转义", { tag: "@desktop" }, async ({ page }) => {
  await seedWard(page, [{ ...record, note: '=1+1\n合成备注,"引号"' }]);
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "导出当前范围" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe("ward-2026-08-31-2026-09-06.csv");
  const downloadPath = await download.path();
  expect(downloadPath).not.toBeNull();
  const csv = await readFile(downloadPath!, "utf8");
  expect(csv).toContain(record.patientName);
  expect(csv).toContain('"\'=1+1\n合成备注,""引号"""');
  expect(csv).not.toContain(record.id);
});

test("Ward 在 320px 可浏览历史和管理长文本记录", { tag: "@mobile" }, async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 320, height: 820 });
  await seedWard(page, [{
    ...record,
    patientName: `模拟患者 ${"SYNTHETIC".repeat(18)}`,
    primaryDiagnosis: `合成诊断 ${"LONGTEXT".repeat(20)}`,
    note: `合成备注 ${"LONGNOTE".repeat(20)}`,
  }]);
  await choosePeriod(page, "本月");
  await expect(rangeButton(page)).toHaveAccessibleName("统计范围：本月 2026 年 9 月");
  await expect(page.getByText("这个范围还没有记录")).toBeVisible();
  await page.getByRole("button", { name: "上一段", exact: true }).click();
  await expect(rangeButton(page)).toHaveAccessibleName("统计范围：上月 2026 年 8 月");
  await expect(page.getByText("当前范围共 1 条")).toBeVisible();
  await page.getByRole("button", { name: "删除记录" }).click();
  await expect(page.getByRole("button", { name: "确认删除", exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath("ward-history-320.png"), fullPage: true });
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "编辑记录" }).click();
  await expect(page.getByRole("dialog", { name: "编辑工作量记录" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath("ward-edit-320.png"), fullPage: true });
});
