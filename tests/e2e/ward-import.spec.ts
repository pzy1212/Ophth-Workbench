import { expect, test, type Page } from "@playwright/test";

const storageKey = "ophth-workbench:v1";
const rows = [1, 2, 3].map((index) => ({ patientName: `模拟患者 IMPORT-${index}`, primaryDiagnosis: `合成诊断 ${index}`, supervisingProfessor: "模拟教授甲" }));
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+sR1kAAAAASUVORK5CYII=", "base64");
async function emptyWard(page: Page) {
  // 固定在排班表日期所在的那一周（2026-10-22，周四）。
  await page.clock.setFixedTime(new Date("2026-10-22T10:00:00+08:00"));
  await page.addInitScript((key) => {
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({ version: 1, projects: [], inboxItems: [], reminders: [], wardEncounters: [], calendarEvents: [], readingRecords: [], personalEntries: [], auditEvents: [] }));
  }, storageKey);
  await page.goto("/ward");
}
async function readImage(page: Page) {
  await page.getByRole("button", { name: "导入排班表", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "导入排班表" });
  await dialog.getByLabel("选择表格图片").setInputFiles({ name: "synthetic-schedule.png", mimeType: "image/png", buffer: png });
  await expect(dialog.getByLabel("第1行姓名")).toHaveValue(rows[0]!.patientName);
  return dialog;
}

test("表格导入只保留勾选患者，周月日历按教授和星期回看", { tag: ["@desktop", "@mobile"] }, async ({ page }, testInfo) => {
  const external: string[] = [];
  page.on("request", (request) => { const url = new URL(request.url()); if (["http:", "https:"].includes(url.protocol) && !["127.0.0.1", "localhost"].includes(url.hostname)) external.push(url.origin); });
  await page.route("**/api/sync/ward/recognize", async (route) => {
    expect(route.request().postDataJSON().image).toMatch(/^data:image\/png;base64,/);
    await route.fulfill({ json: { date: "2026-10-22", rows } });
  });
  await emptyWard(page);
  let dialog = await readImage(page);
  await expect(dialog.getByRole("button", { name: "保存选中的 0 位" })).toBeDisabled();
  await dialog.getByLabel("第1行管床").check(); await dialog.getByLabel("第1行一助").check();
  await dialog.getByLabel("第3行一助").check();
  await dialog.getByLabel("第3行教授").fill("模拟教授乙");
  await page.screenshot({ path: testInfo.outputPath(`ward-import-${testInfo.project.name}.png`), fullPage: true });
  await dialog.getByRole("button", { name: "保存选中的 2 位" }).click();
  await expect(dialog).toBeHidden();
  const capsule = page.getByRole("group", { name: "统计范围", exact: true });
  const range = capsule.getByRole("button", { name: /^统计范围：/ });
  await expect(range).toHaveAccessibleName("统计范围：本周 10/19 – 10/25");
  await expect(page.getByText("当前范围共 2 条")).toBeVisible();
  // 同时管床和一助的记录在两个角色里各计一次，柱子上的例数仍是 2。
  await expect(page.getByRole("button", { name: "只看周四（10/22，2 例）" })).toBeVisible();
  let saved = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), storageKey);
  expect(saved.wardEncounters).toHaveLength(2);
  expect(JSON.stringify(saved)).not.toContain(rows[1]!.patientName);
  expect(JSON.stringify(saved)).not.toContain("data:image");
  expect(JSON.stringify(saved.auditEvents)).not.toContain("模拟患者");
  expect(saved.wardEncounters.find((record: { patientName: string }) => record.patientName === rows[0]!.patientName).roles).toEqual(["primary-care", "first-assistant"]);

  dialog = await readImage(page);
  await dialog.getByLabel("第1行管床").check();
  await dialog.getByRole("button", { name: "保存选中的 1 位" }).click();
  await expect(page.getByRole("status").filter({ hasText: "已导入 0 位，合并角色 0 位，跳过重复 1 位" })).toBeVisible();

  await page.getByRole("button", { name: "导入排班表", exact: true }).click();
  dialog = page.getByRole("dialog", { name: "导入排班表" });
  await dialog.getByRole("button", { name: "粘贴表格文字" }).click();
  await dialog.getByLabel("从表格复制姓名、诊断、教授三列，也可连同表头一起粘贴").fill("2026.10.29\n姓名\t诊断\t教授\n模拟患者 NEXT-WEEK\t合成诊断\t模拟教授甲");
  await dialog.getByRole("button", { name: "读取表格文字" }).click();
  await dialog.getByLabel("第1行管床").check();
  await dialog.getByRole("button", { name: "保存选中的 1 位" }).click();
  await expect(range).toHaveAccessibleName("统计范围：下周 10/26 – 11/1");
  await range.click();
  await capsule.getByRole("option", { name: /^本月 / }).click();
  await expect(range).toHaveAccessibleName("统计范围：本月 2026 年 10 月");
  await expect(page.getByText("当前范围共 3 条")).toBeVisible();

  const professor = async (label: string) => {
    await range.click();
    await capsule.getByLabel("上级教授", { exact: true }).selectOption({ label });
    await page.keyboard.press("Escape");
    await expect(range).toHaveAttribute("aria-expanded", "false");
  };
  await professor("模拟教授甲");
  await expect(page.getByText("当前范围共 2 条")).toBeVisible();
  await expect(range).toHaveAccessibleName("统计范围：本月 2026 年 10 月 · 模拟教授甲");
  // 点柱子只看那个星期几：本月里所有周四一起高亮，其余变淡。
  await page.getByRole("button", { name: "只看周四（10/22，1 例）" }).click();
  await expect(page.getByRole("button", { name: "取消只看周四（10/29，1 例）" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("当前范围共 2 条")).toBeVisible();
  await expect(range).toHaveAccessibleName("统计范围：本月 2026 年 10 月 · 周四 · 模拟教授甲");
  await page.getByRole("button", { name: "只看周五（10/23，0 例）" }).click();
  await expect(page.getByText("这个范围还没有记录", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "所有星期", exact: true }).click();
  await expect(page.getByText("当前范围共 2 条")).toBeVisible();
  await professor("模拟教授乙");
  await expect(page.getByText("当前范围共 1 条")).toBeVisible();
  await professor("全部教授");
  await expect(page.getByText("当前范围共 3 条")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath(`ward-calendar-${testInfo.project.name}.png`), fullPage: true });
  await page.reload();
  await expect(range).toHaveAccessibleName("统计范围：本周 10/19 – 10/25");
  await expect(page.getByText("当前范围共 2 条")).toBeVisible();
  saved = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), storageKey);
  expect(saved.wardEncounters).toHaveLength(3); expect(external).toEqual([]);
});

test("识别缺字可以直接补写，未勾选的缺字行不影响保存", { tag: "@desktop" }, async ({ page }) => {
  await page.route("**/api/sync/ward/recognize", (route) => route.fulfill({ json: { date: null, rows: [{ ...rows[0], patientName: "" }, rows[1]] } }));
  await emptyWard(page);
  await page.getByRole("button", { name: "导入排班表", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "导入排班表" });
  await dialog.getByLabel("选择表格图片").setInputFiles({ name: "synthetic-faint.png", mimeType: "image/png", buffer: png });
  await expect(dialog.getByLabel("第1行姓名")).toHaveValue("");
  await dialog.getByLabel("导入记录日期").fill("2026-10-22");
  await dialog.getByLabel("第1行一助").check();
  await dialog.getByRole("button", { name: "保存选中的 1 位" }).click();
  await expect(dialog.getByRole("alert")).toContainText("补全");
  await dialog.getByLabel("第1行姓名").fill("模拟患者 CORRECTED");
  await dialog.getByRole("button", { name: "保存选中的 1 位" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText("模拟患者 CORRECTED", { exact: true })).toBeVisible();
  await expect(page.getByText(rows[1]!.patientName, { exact: true })).toBeHidden();
});

test("Codex 仅手动调用，失败保留草稿，完成后仍需勾选保存", { tag: ["@desktop", "@mobile"] }, async ({ page }, testInfo) => {
  const providers: string[] = [];
  await page.route("**/api/sync/ward/recognize", async (route) => {
    const provider = route.request().postDataJSON().provider;
    providers.push(provider);
    if (providers.length === 2) await route.fulfill({ status: 503, json: { error: "provider_auth_required" } });
    else await route.fulfill({ json: { date: "2026-10-29", rows: provider === "codex" ? [rows[2], rows[1]] : rows } });
  });
  await emptyWard(page);
  const dialog = await readImage(page);
  expect(providers).toEqual(["local"]);
  await dialog.getByLabel("第1行姓名").fill("模拟患者 已修正");
  await dialog.getByLabel("第1行管床").check();
  await expect(dialog.getByText(/这张图片会发送给 OpenAI/)).toBeVisible();
  await dialog.getByRole("button", { name: "用 Codex 识别", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("登录已失效");
  await expect(dialog.getByLabel("第1行姓名")).toHaveValue("模拟患者 已修正");
  await expect(dialog.getByLabel("第1行管床")).toBeChecked();
  await dialog.getByRole("button", { name: "用 Codex 识别", exact: true }).click();
  await expect(dialog.getByLabel("第1行姓名")).toHaveValue(rows[2]!.patientName);
  await expect(dialog.getByRole("button", { name: "保存选中的 0 位" })).toBeDisabled();
  await expect(dialog.getByLabel("第1行管床")).not.toBeChecked();
  expect(providers).toEqual(["local", "codex", "codex"]);
  const saved = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), storageKey);
  expect(saved.wardEncounters).toHaveLength(0);
  await page.screenshot({ path: testInfo.outputPath(`ward-codex-${testInfo.project.name}.png`), fullPage: true });
  await dialog.getByRole("button", { name: "取消", exact: true }).click();
  await expect(dialog).toBeHidden();
});
