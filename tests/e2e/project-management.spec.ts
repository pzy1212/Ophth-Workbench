import { expect, test, type Page } from "@playwright/test";
import type { Project } from "@ophth-workbench/shared";

const storageKey = "ophth-workbench:v1";

async function startEmpty(page: Page) {
  await page.addInitScript((key) => {
    if (window.localStorage.getItem(key)) return;
    window.localStorage.setItem(key, JSON.stringify({
      version: 1,
      projects: [],
      inboxItems: [],
      reminders: [],
      calendarEvents: [],
      wardEncounters: [],
      auditEvents: [],
    }));
  }, storageKey);
  await page.goto("/projects");
}

async function readProjects(page: Page) {
  return page.evaluate((key) => {
    const snapshot = JSON.parse(window.localStorage.getItem(key) ?? "null") as { projects: Project[] } | null;
    return snapshot?.projects ?? [];
  }, storageKey);
}

/** “筛选项目”胶囊：展开后选一项。 */
async function projectFilter(page: Page, label: "进行中" | "已完成" | "全部") {
  const capsule = page.getByRole("group", { name: "筛选项目", exact: true });
  await capsule.getByRole("button", { name: /^筛选项目：/ }).click();
  await capsule.getByRole("option", { name: new RegExp(`^${label} `) }).click();
  await expect(capsule.getByRole("button", { name: new RegExp(`^筛选项目：${label} `) })).toHaveAttribute("aria-expanded", "false");
}

async function fillProject(page: Page, name: string) {
  const dialog = page.getByRole("dialog", { name: "新增项目" });
  await dialog.getByLabel("项目名称").fill(name);
  await dialog.getByLabel("项目简称").fill("SYN-RESEARCH");
  await dialog.getByLabel("研究问题").fill("合成研究问题：不同练习安排的记录完整度是否一致？");
  await dialog.getByLabel("唯一下一步").fill("完成合成研究方案初稿。");
  return dialog;
}

test("项目可新增、编辑、推进、完成并精确撤销删除", { tag: "@desktop" }, async ({ page }, testInfo) => {
  const name = "合成 E2E 项目完整管理";
  await startEmpty(page);
  await expect(page.getByText("暂无进行中的项目")).toBeVisible();
  await page.getByRole("button", { name: "新增项目", exact: true }).click();
  const createDialog = await fillProject(page, name);
  await createDialog.getByLabel("目标期刊").fill("Synthetic Research Journal");
  await createDialog.getByLabel("截止日期").fill("2026-10-18");
  await createDialog.getByLabel("当前阻塞").fill("等待合成方案复核");
  await createDialog.getByLabel("备注").fill("用于本地项目管理验证的合成记录");
  await createDialog.getByRole("button", { name: "保存项目" }).click();
  await expect(createDialog).toBeHidden();

  const project = page.getByRole("article", { name, exact: true });
  await expect(project).toBeVisible();
  await expect(project.getByText("Synthetic Research Journal", { exact: true })).toBeVisible();
  await expect(project.getByText("阻塞：等待合成方案复核", { exact: true })).toBeVisible();
  const created = (await readProjects(page))[0]!;
  expect(created.name).toBe(name);
  expect(created.deadline).toBe("2026-10-18");
  expect(created.sections.length).toBeGreaterThan(0);
  await project.getByRole("combobox").first().selectOption("final");
  // 进度由章节状态派生：块图与“已定稿 n / 总数”同时更新，不画主观百分比。
  await expect(project.getByRole("img", { name: /1 项已定稿/ })).toBeVisible();
  await expect(project.getByText(`已定稿 1 / ${created.sections.length}`, { exact: true })).toBeVisible();
  expect((await readProjects(page))[0]?.progress.completedItems).toBe(1);

  await page.reload();
  await expect(project.getByRole("combobox").first()).toHaveValue("final");
  await project.getByRole("button", { name: "编辑项目", exact: true }).click();
  const editDialog = page.getByRole("dialog", { name: "编辑项目", exact: true });
  await editDialog.getByLabel("项目阶段").selectOption("published");
  await editDialog.getByLabel("当前阻塞").fill("");
  await editDialog.getByLabel("唯一下一步").fill("整理合成成果记录。");
  await editDialog.getByRole("button", { name: "保存项目" }).click();
  await expect(page.getByRole("group", { name: "筛选项目", exact: true }).getByRole("button", { name: /^筛选项目：已完成 / })).toBeVisible();
  await expect(project.locator(".chips").getByText("已发表", { exact: true })).toBeVisible();
  await expect(project.locator(".next-box")).toContainText("整理合成成果记录。");
  await expect(project.getByText(/^阻塞：/)).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath("projects-desktop.png"), fullPage: true });
  const beforeDelete = (await readProjects(page))[0]!;
  expect(beforeDelete.blocker).toBeNull();

  await project.getByRole("button", { name: "删除项目", exact: true }).click();
  let confirmation = project.getByRole("group", { name: `确认删除项目：${name}` });
  await expect(confirmation.getByRole("button", { name: "取消", exact: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(confirmation).toBeHidden();
  await expect(project.getByRole("button", { name: "删除项目", exact: true })).toBeFocused();
  await project.getByRole("button", { name: "删除项目", exact: true }).click();
  confirmation = project.getByRole("group", { name: `确认删除项目：${name}` });
  await confirmation.getByRole("button", { name: "确认删除", exact: true }).click();
  await expect(project).toBeHidden();
  expect(await readProjects(page)).toEqual([]);
  await page.getByRole("button", { name: "撤销", exact: true }).click();
  await expect.poll(async () => (await readProjects(page))[0]).toEqual(beforeDelete);
  await page.reload();
  await projectFilter(page, "已完成");
  await expect(project).toBeVisible();
  await expect(project.getByRole("combobox").first()).toHaveValue("final");
});

test("窄屏项目表单与长内容保持可用并支持键盘关闭", { tag: "@mobile" }, async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 320, height: 760 });
  await startEmpty(page);
  const trigger = page.getByRole("button", { name: "新增项目", exact: true });
  await trigger.click();
  let dialog = page.getByRole("dialog", { name: "新增项目" });
  await expect(dialog.getByLabel("项目名称")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();

  await trigger.click();
  const name = `SYNTHETIC-${"X".repeat(100)}`;
  dialog = await fillProject(page, name);
  await dialog.getByLabel("唯一下一步").fill(`SYNTHETIC-ACTION-${"Y".repeat(150)}`);
  await dialog.getByLabel("备注").fill(`SYNTHETIC-NOTE-${"Z".repeat(150)}`);
  await page.screenshot({ path: testInfo.outputPath("projects-mobile-dialog.png"), fullPage: true });
  await dialog.getByRole("button", { name: "保存项目" }).click();
  await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
  const dimensions = await page.evaluate(() => ({
    width: document.documentElement.clientWidth,
    scroll: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth),
  }));
  expect(dimensions.scroll).toBeLessThanOrEqual(dimensions.width + 1);
  await page.screenshot({ path: testInfo.outputPath("projects-mobile.png"), fullPage: true });
});
