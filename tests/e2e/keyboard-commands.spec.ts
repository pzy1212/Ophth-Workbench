import { expect, test } from "@playwright/test";

test("编辑表单独占键盘，关闭后可搜索中英文 Inbox", { tag: ["@desktop", "@mobile"] }, async ({ page }) => {
  await page.goto("/projects");
  const trigger = page.getByRole("button", { name: "新增项目", exact: true });
  await trigger.click();
  const form = page.getByRole("dialog", { name: "新增项目", exact: true });
  const name = form.getByLabel("项目名称");
  await name.fill("合成的未保存项目草稿");
  await page.keyboard.press("Control+k");
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await expect(name).toBeFocused();
  await expect(name).toHaveValue("合成的未保存项目草稿");
  const cancel = form.getByRole("button", { name: "取消", exact: true });
  await cancel.focus();
  await page.keyboard.press("c");
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await expect(cancel).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(form).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await expect(page.locator("body")).not.toHaveCSS("overflow", "hidden");

  await page.keyboard.press("Control+k");
  const command = page.getByRole("dialog", { name: "全局搜索与命令" });
  const search = command.getByRole("searchbox", { name: "搜索页面" });
  for (const query of ["Inbox", "收件箱"]) {
    await search.fill(query);
    await expect(command.getByRole("button")).toHaveCount(1);
    await expect(command.getByRole("button", { name: /^Inbox\s*收件箱$/ })).toBeVisible();
  }
  await page.keyboard.press("Tab");
  await expect(command.getByRole("button", { name: /^Inbox\s*收件箱$/ })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/inbox$/);
  await expect(page.getByRole("heading", { level: 1, name: "收件箱" })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("手机导航不被其他全局快捷键叠开", { tag: "@mobile" }, async ({ page }) => {
  await page.goto("/");
  // 手机停靠栏的“更多”打开全部导航。
  const trigger = page.getByRole("navigation", { name: "主导航" }).getByRole("button", { name: "更多", exact: true });
  await trigger.click();
  const menu = page.getByRole("dialog", { name: "全部导航", exact: true });
  const close = menu.getByRole("button", { name: "关闭导航", exact: true });
  await expect(close).toBeFocused();
  await page.keyboard.press("c");
  await page.keyboard.press("Control+k");
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await expect(close).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await expect(page.locator("body")).not.toHaveCSS("overflow", "hidden");
});
