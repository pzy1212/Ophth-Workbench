import { expect, test, type Page } from "@playwright/test";

const workspaceStorageKey = "ophth-workbench:v1";

const modules = [
  { label: "Today", path: "/", heading: "今日概览" },
  { label: "Case", path: "/cases", heading: "病例精读" },
  { label: "Learn", path: "/learn", heading: "疾病学习" },
  { label: "Projects", path: "/projects", heading: "项目" },
  { label: "Ward", path: "/ward", heading: "病房工作量" },
  { label: "Calendar", path: "/calendar", heading: "日程" },
  { label: "Review", path: "/review", heading: "回顾" },
  { label: "Todo List", path: "/todo-list", heading: "Todo List" },
  { label: "Inbox", path: "/inbox", heading: "收件箱" },
  { label: "Settings", path: "/settings", heading: "设置" },
] as const;

/** 停靠栏浮在内容上：滚到底时，页面最后一块内容必须完整露在停靠栏上方。 */
async function expectLastContentClearsDock(page: Page, route: string) {
  const dock = page.getByRole("navigation", { name: "主导航" });
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await page.waitForTimeout(120);
  const dockTop = (await dock.boundingBox())!.y;
  const contentBottom = await page.evaluate(() => {
    const main = document.getElementById("main-content")!;
    const blocks = Array.from(main.children).filter((element) => {
      const rect = element.getBoundingClientRect();
      return rect.height > 0 && getComputedStyle(element).position !== "fixed";
    });
    return Math.max(...blocks.map((element) => element.getBoundingClientRect().bottom));
  });
  expect(contentBottom, `${route} 的最后一块内容被停靠栏挡住`).toBeLessThanOrEqual(dockTop + 1);
}

test("停靠栏到达全部页面、标出当前页且不遮挡页底内容", { tag: "@desktop" }, async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const dock = page.getByRole("navigation", { name: "主导航" });
  await expect(dock.getByRole("link")).toHaveCount(modules.length);
  for (const item of modules) {
    await dock.getByRole("link", { name: item.label, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`${item.path === "/" ? "/" : item.path}$`));
    await expect(page.getByRole("heading", { level: 1, name: item.heading })).toBeVisible();
    await expect(dock.getByRole("link", { name: item.label, exact: true })).toHaveAttribute("aria-current", "page");
    await expect(dock.locator('[aria-current="page"]')).toHaveCount(1);
    await expectLastContentClearsDock(page, item.path);
  }
});

test("停靠栏可用键盘进入并换页，悬停时放大并显示名称", { tag: "@desktop" }, async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const dock = page.getByRole("navigation", { name: "主导航" });
  const ward = dock.getByRole("link", { name: "Ward", exact: true });
  await ward.focus();
  await expect(ward).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/ward$/);

  const tile = (label: string) => dock.getByRole("link", { name: label, exact: true }).locator(".dock-tile");
  const restWidth = (await tile("Calendar").boundingBox())!.width;
  await dock.getByRole("link", { name: "Calendar", exact: true }).hover();
  await expect.poll(async () => (await tile("Calendar").boundingBox())!.width).toBeGreaterThan(restWidth * 1.3);
  await expect(dock.getByRole("link", { name: "Calendar", exact: true }).locator(".dock-tip")).toBeVisible();
  // 远处的图标基本不变：放大按指针距离递减。
  expect((await tile("Settings").boundingBox())!.width).toBeLessThan(restWidth * 1.15);
  await page.mouse.move(720, 200);
  await expect.poll(async () => (await tile("Calendar").boundingBox())!.width).toBeLessThan(restWidth + 1);
});

test("键盘可将工作台全屏，换页后可退出并响应浏览器退出", { tag: "@desktop" }, async ({ page }) => {
  await page.goto("/");
  const dock = page.getByRole("navigation", { name: "主导航" });
  const enter = dock.getByRole("button", { name: "进入全屏" });
  const exit = dock.getByRole("button", { name: "退出全屏" });
  const fullscreen = page.locator("html:fullscreen");
  await enter.focus();
  await page.keyboard.press("Enter");
  await expect(fullscreen).toHaveCount(1);

  await dock.getByRole("link", { name: "Projects", exact: true }).click();
  await expect(page).toHaveURL(/\/projects$/);
  await expect(fullscreen).toHaveCount(1);
  await exit.click();
  await expect(fullscreen).toHaveCount(0);

  await enter.click();
  await expect(fullscreen).toHaveCount(1);
  await page.evaluate(() => document.exitFullscreen());
  await expect(enter).toBeVisible();
});

test("减少动态效果时停靠栏不放大", { tag: "@desktop" }, async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const dock = page.getByRole("navigation", { name: "主导航" });
  const calendar = dock.getByRole("link", { name: "Calendar", exact: true });
  const restWidth = (await calendar.locator(".dock-tile").boundingBox())!.width;
  await calendar.hover();
  await page.waitForTimeout(400);
  expect((await calendar.locator(".dock-tile").boundingBox())!.width).toBeLessThan(restWidth + 1);
});

test("调节基础尺寸后仍能悬停放大，最窄桌面的大号停靠栏保持在屏内", { tag: "@desktop" }, async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/settings");
  const slider = page.getByRole("slider", { name: "悬浮菜单栏大小" });
  const dock = page.getByRole("navigation", { name: "主导航" });
  const calendar = dock.getByRole("link", { name: "Calendar", exact: true });
  for (const [key, expected] of [["End", 64.4], ["Home", 36.8]] as const) {
    await slider.focus();
    await slider.press(key);
    await expect.poll(async () => (await calendar.boundingBox())!.width).toBeCloseTo(expected, 0);
    await calendar.hover();
    await expect.poll(async () => (await calendar.boundingBox())!.width).toBeGreaterThan(expected * 1.3);
    await page.mouse.move(720, 200);
    await expect.poll(async () => (await calendar.boundingBox())!.width).toBeCloseTo(expected, 0);
  }
  await slider.focus();
  await slider.press("End");
  await expect(slider).toHaveValue("140");
  await page.setViewportSize({ width: 841, height: 900 });
  for (const edge of [dock.getByRole("link", { name: "Today", exact: true }), dock.getByRole("button", { name: "进入全屏" })]) {
    await edge.hover();
    await expect.poll(async () => {
      const bounds = (await dock.boundingBox())!;
      return bounds.x >= 11 && bounds.x + bounds.width <= 830;
    }).toBe(true);
    await page.mouse.move(420, 200);
  }
});

test("液态玻璃按配方叠加白层与亮边，旧侧栏记录不再影响页面", { tag: "@desktop" }, async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("ophth-workbench:sidebar-collapsed", "true"));
  await page.goto("/");
  const dock = page.getByRole("navigation", { name: "主导航" });
  await expect(dock).toBeVisible();
  await expect(page.getByRole("complementary", { name: "主导航" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /侧栏/ })).toHaveCount(0);
  // Chromium 用背景滤镜实现折射；白层 10%，外圈 1px 亮边。
  await expect(page.locator("html")).toHaveClass(/lg-backdrop/);
  const layers = await dock.evaluate((element) => ({
    white: getComputedStyle(element, "::before").backgroundColor,
    rimPadding: getComputedStyle(element, "::after").paddingTop,
    lens: getComputedStyle(element.querySelector(".lg-lens")!).getPropertyValue("backdrop-filter"),
  }));
  expect(layers.white).toBe("rgba(255, 255, 255, 0.1)");
  expect(layers.rimPadding).toBe("1px");
  expect(layers.lens).toContain("url(");
  expect(await page.evaluate((key) => localStorage.getItem(key), workspaceStorageKey)).toBeNull();
});

test("手机停靠栏保留四项，其余在“更多”里并恢复焦点", { tag: "@mobile" }, async ({ page }) => {
  await page.goto("/");
  const dock = page.getByRole("navigation", { name: "主导航" });
  for (const label of ["Today", "Projects", "Ward", "Calendar"]) await expect(dock.getByRole("link", { name: label, exact: true })).toBeVisible();
  for (const label of ["Case", "Learn", "Review", "Todo List", "Inbox", "Settings"]) await expect(dock.getByRole("link", { name: label, exact: true })).toBeHidden();
  await expect(page.getByRole("banner", { name: "页面栏" })).toContainText("眼科工作台");
  await expect(page.getByRole("banner", { name: "页面栏" }).locator("time")).toHaveCount(0);

  const more = dock.getByRole("button", { name: "更多", exact: true });
  await more.click();
  const sheet = page.getByRole("dialog", { name: "全部导航", exact: true });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole("link")).toHaveCount(modules.length);
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await expect(more).toBeFocused();

  await more.press("c");
  const capture = page.getByRole("dialog", { name: "快速记录", exact: true });
  await expect(capture).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(capture).toHaveCount(0);
  await expect(more).toBeFocused();

  await more.click();
  await page.getByRole("dialog", { name: "全部导航", exact: true }).getByRole("link", { name: "Learn", exact: true }).click();
  await expect(page).toHaveURL(/\/learn$/);
  await expect(page.getByRole("dialog", { name: "全部导航", exact: true })).toHaveCount(0);
  await expect(page.getByRole("banner", { name: "页面栏" })).toContainText("学习");
  await expectLastContentClearsDock(page, "/learn");
});

test("窄屏在更多面板切换全屏", { tag: "@mobile" }, async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("ophth-workbench:appearance:v1", JSON.stringify({ palette: "night" })));
  await page.goto("/");
  const dock = page.getByRole("navigation", { name: "主导航" });
  const more = dock.getByRole("button", { name: "更多", exact: true });
  const sheet = page.getByRole("dialog", { name: "全部导航", exact: true });
  const fullscreen = page.locator("html:fullscreen");
  await expect(dock.getByRole("button", { name: "进入全屏" })).toBeHidden();
  await more.click();
  await sheet.getByRole("button", { name: "进入全屏" }).click();
  await expect(fullscreen).toHaveCount(1);
  await expect(sheet).toHaveCount(0);

  await more.click();
  await sheet.getByRole("button", { name: "退出全屏" }).click();
  await expect(fullscreen).toHaveCount(0);
  await expect(sheet).toHaveCount(0);
});
