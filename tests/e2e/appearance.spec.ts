import { expect, test } from "@playwright/test";

const appearanceKey = "ophth-workbench:appearance:v1";
const workspaceKey = "ophth-workbench:v1";

test("配色在设置最下面展开选择，首屏即生效且不进入工作台快照", { tag: "@desktop" }, async ({ page }) => {
  // 记录每次文档解析完成时 <html> 上的配色：首屏脚本必须在 React 接管前就写好。
  await page.addInitScript(() => {
    document.addEventListener("DOMContentLoaded", () => {
      const seen = JSON.parse(sessionStorage.getItem("palette-at-parse") ?? "[]") as (string | null)[];
      seen.push(document.documentElement.getAttribute("data-palette"));
      sessionStorage.setItem("palette-at-parse", JSON.stringify(seen));
    });
  });
  await page.goto("/settings");
  const look = page.getByRole("region", { name: "外观", exact: true });
  const sections = page.locator("main section[aria-labelledby]");
  await expect(sections.last()).toHaveAttribute("aria-labelledby", "st-look");

  const disclosure = look.getByRole("button", { name: /^配色/ });
  await expect(disclosure).toHaveAttribute("aria-expanded", "false");
  await expect(disclosure).toContainText("光谱");
  await expect(look.getByRole("radiogroup", { name: "配色" }).getByRole("radio", { name: "光谱" })).toBeHidden();
  await disclosure.click();
  const palettes = look.getByRole("radiogroup", { name: "配色" });
  await expect(palettes.getByRole("radio")).toHaveText(["光谱", "雾色", "暖砂", "青瓷", "夜航"]);
  await palettes.getByRole("radio", { name: "夜航", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-palette", "night");
  const background = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const [r, g, b] = background.match(/\d+/g)!.map(Number);
  expect((r! + g! + b!) / 3, `夜航画布应为深色：${background}`).toBeLessThan(40);
  await page.keyboard.press("Escape");
  await expect(disclosure).toHaveAttribute("aria-expanded", "false");
  await expect(disclosure).toBeFocused();

  expect(JSON.parse((await page.evaluate((key) => localStorage.getItem(key), appearanceKey))!)).toEqual({ palette: "night", moduleGlass: true, dockSize: 100, landscapeDockWidth: 67 });
  expect(await page.evaluate((key) => localStorage.getItem(key), workspaceKey)).toBeNull();

  await page.goto("/ward");
  await expect(page.locator("html")).toHaveAttribute("data-palette", "night");
  await page.reload();
  const parsed = JSON.parse((await page.evaluate(() => sessionStorage.getItem("palette-at-parse")))!) as (string | null)[];
  expect(parsed.at(-1), "刷新后首屏脚本应先写好夜航配色").toBe("night");

  await page.goto("/settings");
  await page.getByRole("region", { name: "外观", exact: true }).getByRole("button", { name: /^配色/ }).click();
  await page.getByRole("radiogroup", { name: "配色" }).getByRole("radio", { name: "光谱", exact: true }).click();
  await expect(page.locator("html")).not.toHaveAttribute("data-palette");
});

test("首页模块玻璃可关闭，并在其他标签页同步", { tag: "@desktop" }, async ({ page, context }) => {
  await page.goto("/settings");
  await expect(page.locator("html")).toHaveClass(/mod-glass/);
  const other = await context.newPage();
  await other.goto("/");
  await expect(other.locator("html")).toHaveClass(/mod-glass/);
  await expect(other.locator(".home-aura")).toBeVisible();

  const glass = page.getByRole("switch", { name: "首页模块玻璃", exact: true });
  await expect(glass).toBeChecked();
  await glass.click();
  await expect(glass).not.toBeChecked();
  await expect(page.locator("html")).not.toHaveClass(/mod-glass/);
  await expect(other.locator("html")).not.toHaveClass(/mod-glass/);
  await expect(other.locator(".home-aura")).toBeHidden();
  await other.reload();
  await expect(other.locator("html")).not.toHaveClass(/mod-glass/);
});

test("悬浮菜单栏大小即时生效，刷新换页和跨标签保留，并能恢复默认", { tag: ["@desktop", "@mobile"] }, async ({ page, context }) => {
  await page.addInitScript(() => document.addEventListener("DOMContentLoaded", () => {
    sessionStorage.setItem("dock-size-at-parse", document.documentElement.style.getPropertyValue("--dock-scale"));
  }));
  await page.goto("/settings");
  const slider = page.getByRole("slider", { name: "悬浮菜单栏大小", exact: true });
  const dock = page.getByRole("navigation", { name: "主导航", exact: true });
  await expect(slider).toHaveValue("100");
  const initialWidth = (await dock.boundingBox())!.width;
  const other = await context.newPage();
  await other.goto("/todo-list");

  await slider.focus();
  await slider.press("End");
  await expect(slider).toHaveValue("140");
  await expect.poll(async () => (await dock.boundingBox())!.width).toBeGreaterThan(initialWidth);
  await expect.poll(() => other.locator("html").evaluate((element) => element.style.getPropertyValue("--dock-scale"))).toBe("1.4");
  expect(await page.evaluate((key) => localStorage.getItem(key), workspaceKey)).toBeNull();
  await page.reload();
  await expect(slider).toHaveValue("140");
  expect(await page.evaluate(() => sessionStorage.getItem("dock-size-at-parse"))).toBe("1.4");
  await dock.getByRole("link", { name: "Ward", exact: true }).click();
  await expect(page).toHaveURL(/\/ward$/);
  await expect.poll(() => page.locator("html").evaluate((element) => element.style.getPropertyValue("--dock-scale"))).toBe("1.4");
  await page.goto("/settings");
  await slider.focus();
  await slider.press("Home");
  await expect(slider).toHaveValue("80");
  await expect.poll(async () => (await dock.boundingBox())!.width).toBeLessThan(initialWidth);
  await slider.press("ArrowRight");
  await expect(slider).toHaveValue("85");
  await page.getByRole("button", { name: "恢复默认", exact: true }).click();
  await expect(slider).toHaveValue("100");
  await expect.poll(() => other.locator("html").evaluate((element) => element.style.getPropertyValue("--dock-scale"))).toBe("1");
});

test("大号停靠栏适应窄屏且不遮挡外观设置，夜航和减少动态效果下仍可操作", { tag: ["@desktop", "@mobile"] }, async ({ page }, testInfo) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const mobile = testInfo.project.name === "mobile";
  for (const width of mobile ? [390, 320] : [1440, 841]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/settings");
    const slider = page.getByRole("slider", { name: "悬浮菜单栏大小" });
    await slider.focus();
    await slider.press("End");
    await expect(slider).toHaveValue("140");
    await page.getByRole("button", { name: /^配色/ }).click();
    await page.getByRole("radio", { name: "夜航", exact: true }).click();
    await expect(page.locator("html")).toHaveAttribute("data-palette", "night");
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const dock = page.getByRole("navigation", { name: "主导航" });
    const bounds = (await dock.boundingBox())!;
    expect(bounds.x).toBeGreaterThanOrEqual(11);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(width - 11);
    expect((await page.getByRole("region", { name: "外观", exact: true }).boundingBox())!.y + (await page.getByRole("region", { name: "外观", exact: true }).boundingBox())!.height).toBeLessThanOrEqual(bounds.y);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    if (mobile) {
      const more = dock.getByRole("button", { name: "更多", exact: true });
      expect((await more.boundingBox())!.width).toBeGreaterThanOrEqual(44);
      await more.click();
      await expect(page.getByRole("dialog", { name: "全部导航" })).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(more).toBeFocused();
    }
  }
});
