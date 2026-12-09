import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { appearanceBootScript, appearanceStorageKey, defaultAppearance, parseAppearance } from "./appearance-shared";

const workspaceKey = "ophth-workbench:v1";

function resetRoot() {
  document.documentElement.removeAttribute("data-palette");
  document.documentElement.classList.remove("mod-glass");
  document.documentElement.style.removeProperty("--dock-scale");
  document.documentElement.style.removeProperty("--landscape-dock-width");
}

/** 每条用例拿到一份全新的外观模块（模块里缓存着本页的外观状态）。 */
async function loadSettings() {
  vi.resetModules();
  const { AppearanceSettings } = await import("@/app/settings/appearance-settings");
  return AppearanceSettings;
}

beforeEach(() => {
  window.localStorage.clear();
  resetRoot();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.localStorage.clear();
  resetRoot();
});

describe("parseAppearance", () => {
  it("falls back to the default palette and module glass for missing or malformed values", () => {
    expect(parseAppearance(null)).toEqual(defaultAppearance);
    expect(parseAppearance("not json")).toEqual(defaultAppearance);
    expect(parseAppearance("null")).toEqual(defaultAppearance);
    expect(parseAppearance(JSON.stringify({ palette: "neon", moduleGlass: "yes" }))).toEqual(defaultAppearance);
    expect(parseAppearance(JSON.stringify({ palette: "night", moduleGlass: false }))).toEqual({ ...defaultAppearance, palette: "night", moduleGlass: false });
    expect(parseAppearance(JSON.stringify({ palette: "sand" }))).toEqual({ ...defaultAppearance, palette: "sand" });
  });
});

describe("first-paint appearance script", () => {
  const boot = () => new Function(appearanceBootScript)();

  it("applies a saved palette, glass preference and theme-color before hydration", () => {
    const meta = document.createElement("meta");
    meta.name = "theme-color";
    meta.content = "#f2f4f7";
    document.head.appendChild(meta);
    try {
      window.localStorage.setItem(appearanceStorageKey, JSON.stringify({ palette: "night", moduleGlass: false }));
      boot();
      expect(document.documentElement).toHaveAttribute("data-palette", "night");
      expect(document.documentElement).not.toHaveClass("mod-glass");
      expect(meta.content).toBe("#0c0f12");
    } finally {
      meta.remove();
    }
  });

  it("keeps the default spectrum palette for unknown, malformed or unreadable storage", () => {
    window.localStorage.setItem(appearanceStorageKey, JSON.stringify({ palette: "<script>", moduleGlass: 1 }));
    boot();
    expect(document.documentElement).not.toHaveAttribute("data-palette");
    expect(document.documentElement).toHaveClass("mod-glass");
    resetRoot();
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new DOMException("blocked", "SecurityError"); });
    boot();
    expect(document.documentElement).not.toHaveAttribute("data-palette");
    expect(document.documentElement).toHaveClass("mod-glass");
  });

  it.each([
    [undefined, 100], [80, 80], [105, 105], [102, 100], [138, 140], [140, 140],
    [0, 100], [79, 100], [141, 100], ["120", 100], [null, 100], [true, 100], ["<script>", 100],
  ])("validates dock size %s consistently for first paint and hydration", (dockSize, expected) => {
    const raw = JSON.stringify({ palette: "night", moduleGlass: false, dockSize });
    window.localStorage.setItem(appearanceStorageKey, raw);
    boot();
    expect(parseAppearance(raw)).toEqual({ ...defaultAppearance, palette: "night", moduleGlass: false, dockSize: expected });
    expect(document.documentElement.style.getPropertyValue("--dock-scale")).toBe(String(expected / 100));
  });

  it.each([
    [undefined, 67], [50, 50], [74.6, 75], [100, 100], [49, 67], [101, 67], ["80", 67], [null, 67],
  ])("validates landscape dock width %s consistently for first paint and hydration", (landscapeDockWidth, expected) => {
    const raw = JSON.stringify({ dockSize: 115, landscapeDockWidth });
    window.localStorage.setItem(appearanceStorageKey, raw);
    boot();
    expect(parseAppearance(raw)).toEqual({ ...defaultAppearance, dockSize: 115, landscapeDockWidth: expected });
    expect(document.documentElement.style.getPropertyValue("--landscape-dock-width")).toBe(String(expected / 100));
    expect(document.documentElement.style.getPropertyValue("--dock-scale")).toBe("1.15");
  });
});

describe("AppearanceSettings", () => {
  it("opens the palette drawer, applies a palette and stores it apart from the workspace snapshot", async () => {
    const AppearanceSettings = await loadSettings();
    render(<AppearanceSettings />);
    const disc = screen.getByRole("button", { name: /配色\s*光谱/ });
    expect(disc).toHaveAttribute("aria-expanded", "false");
    // 收起时配色卡在惰性区域里：读屏和 Tab 都到不了（测试库不按 inert 计算可访问性，这里直接检查）。
    expect(screen.getByRole("radiogroup", { name: "配色" }).closest("[inert]")).not.toBeNull();

    fireEvent.click(disc);
    expect(disc).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("radiogroup", { name: "配色" }).closest("[inert]")).toBeNull();
    const palettes = within(screen.getByRole("radiogroup", { name: "配色" }));
    expect(palettes.getAllByRole("radio").map((radio) => radio.textContent)).toEqual(["光谱", "雾色", "暖砂", "青瓷", "夜航"]);
    expect(palettes.getByRole("radio", { name: "光谱" })).toHaveAttribute("aria-checked", "true");

    fireEvent.click(palettes.getByRole("radio", { name: "夜航" }));
    expect(document.documentElement).toHaveAttribute("data-palette", "night");
    expect(palettes.getByRole("radio", { name: "夜航" })).toHaveAttribute("aria-checked", "true");
    expect(JSON.parse(window.localStorage.getItem(appearanceStorageKey)!)).toEqual({ ...defaultAppearance, palette: "night" });
    expect(window.localStorage.getItem(workspaceKey)).toBeNull();

    fireEvent.click(palettes.getByRole("radio", { name: "光谱" }));
    expect(document.documentElement).not.toHaveAttribute("data-palette");
  });

  it("moves through palettes with arrow keys and closes with Escape back on the disclosure", async () => {
    const AppearanceSettings = await loadSettings();
    render(<AppearanceSettings />);
    const disc = screen.getByRole("button", { name: /配色/ });
    fireEvent.click(disc);
    const group = screen.getByRole("radiogroup", { name: "配色" });
    fireEvent.keyDown(group, { key: "ArrowRight" });
    expect(document.documentElement).toHaveAttribute("data-palette", "mist");
    expect(within(group).getByRole("radio", { name: "雾色" })).toHaveFocus();
    fireEvent.keyDown(group, { key: "End" });
    expect(document.documentElement).toHaveAttribute("data-palette", "night");
    fireEvent.keyDown(group, { key: "Escape" });
    expect(disc).toHaveAttribute("aria-expanded", "false");
    expect(disc).toHaveFocus();
  });

  it("turns module glass off and on", async () => {
    const AppearanceSettings = await loadSettings();
    document.documentElement.classList.add("mod-glass");
    render(<AppearanceSettings />);
    const glass = screen.getByRole("switch", { name: "首页模块玻璃" });
    expect(glass).toBeChecked();
    fireEvent.click(glass);
    expect(glass).not.toBeChecked();
    expect(document.documentElement).not.toHaveClass("mod-glass");
    expect(JSON.parse(window.localStorage.getItem(appearanceStorageKey)!)).toEqual({ ...defaultAppearance, moduleGlass: false });
    fireEvent.click(glass);
    expect(document.documentElement).toHaveClass("mod-glass");
  });

  it("resizes the dock immediately, preserves the other choices and resets only its size", async () => {
    window.localStorage.setItem(workspaceKey, "untouched workspace");
    window.localStorage.setItem(appearanceStorageKey, JSON.stringify({ palette: "night", moduleGlass: false, landscapeDockWidth: 80 }));
    const AppearanceSettings = await loadSettings();
    render(<AppearanceSettings />);
    const slider = screen.getByRole("slider", { name: "悬浮菜单栏大小" });
    const reset = screen.getByRole("button", { name: /^恢复默认$/ });
    expect(slider).toHaveValue("100");
    expect(reset).toBeDisabled();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();

    fireEvent.change(slider, { target: { value: "140" } });
    expect(document.documentElement.style.getPropertyValue("--dock-scale")).toBe("1.4");
    expect(slider).toHaveAttribute("aria-valuetext", "140%");
    expect(JSON.parse(window.localStorage.getItem(appearanceStorageKey)!)).toEqual({ palette: "night", moduleGlass: false, dockSize: 140, landscapeDockWidth: 80 });
    expect(window.localStorage.getItem(workspaceKey)).toBe("untouched workspace");

    fireEvent.click(reset);
    expect(slider).toHaveValue("100");
    expect(reset).toBeDisabled();
    expect(document.documentElement.style.getPropertyValue("--dock-scale")).toBe("1");
    expect(JSON.parse(window.localStorage.getItem(appearanceStorageKey)!)).toEqual({ palette: "night", moduleGlass: false, dockSize: 100, landscapeDockWidth: 80 });
  });

  it("stores landscape dock width separately from workspace records and resets it independently of dock size", async () => {
    const saved = { palette: "night", moduleGlass: false, dockSize: 120 };
    window.localStorage.setItem(appearanceStorageKey, JSON.stringify(saved));
    window.localStorage.setItem(workspaceKey, "untouched workspace");
    const AppearanceSettings = await loadSettings();
    render(<AppearanceSettings />);
    const slider = screen.getByRole("slider", { name: "横屏菜单宽度" });
    const reset = screen.getByRole("button", { name: "恢复横屏菜单宽度默认值" });
    expect(slider).toHaveValue("67");
    expect(slider).toHaveAttribute("aria-valuetext", "67%（默认）");
    expect(reset).toBeDisabled();

    fireEvent.change(slider, { target: { value: "82" } });
    expect(document.documentElement.style.getPropertyValue("--landscape-dock-width")).toBe("0.82");
    expect(slider).toHaveAttribute("aria-valuetext", "82%");
    expect(JSON.parse(window.localStorage.getItem(appearanceStorageKey)!)).toEqual({ ...saved, landscapeDockWidth: 82 });
    expect(window.localStorage.getItem(workspaceKey)).toBe("untouched workspace");

    fireEvent.click(reset);
    expect(slider).toHaveValue("67");
    expect(reset).toBeDisabled();
    expect(document.documentElement.style.getPropertyValue("--landscape-dock-width")).toBe("0.67");
    expect(JSON.parse(window.localStorage.getItem(appearanceStorageKey)!)).toEqual({ ...saved, landscapeDockWidth: 67 });
  });

  it("keeps the choice for this page when browser storage refuses the write", async () => {
    const AppearanceSettings = await loadSettings();
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new DOMException("full", "QuotaExceededError"); });
    render(<AppearanceSettings />);
    fireEvent.click(screen.getByRole("button", { name: /配色/ }));
    fireEvent.click(screen.getByRole("radio", { name: "暖砂" }));
    expect(document.documentElement).toHaveAttribute("data-palette", "sand");
    expect(screen.getByRole("radio", { name: "暖砂" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("button", { name: /配色\s*暖砂/ })).toBeInTheDocument();
    const slider = screen.getByRole("slider", { name: "悬浮菜单栏大小" });
    fireEvent.change(slider, { target: { value: "85" } });
    expect(slider).toHaveValue("85");
    expect(document.documentElement.style.getPropertyValue("--dock-scale")).toBe("0.85");
    expect(document.documentElement).toHaveAttribute("data-palette", "sand");
  });

  it("follows a palette changed in another tab", async () => {
    const AppearanceSettings = await loadSettings();
    render(<AppearanceSettings />);
    window.localStorage.setItem(appearanceStorageKey, JSON.stringify({ palette: "celadon", moduleGlass: false, dockSize: 135, landscapeDockWidth: 77 }));
    act(() => window.dispatchEvent(new StorageEvent("storage", { key: appearanceStorageKey })));
    expect(document.documentElement).toHaveAttribute("data-palette", "celadon");
    expect(document.documentElement).not.toHaveClass("mod-glass");
    expect(screen.getByRole("button", { name: /配色\s*青瓷/ })).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: "首页模块玻璃" })).not.toBeChecked();
    expect(screen.getByRole("slider", { name: "悬浮菜单栏大小" })).toHaveValue("135");
    expect(document.documentElement.style.getPropertyValue("--dock-scale")).toBe("1.35");
    expect(screen.getByRole("slider", { name: "横屏菜单宽度" })).toHaveValue("77");
    expect(document.documentElement.style.getPropertyValue("--landscape-dock-width")).toBe("0.77");
  });
});

describe("useAppearanceSync", () => {
  it("applies an appearance changed in another tab on pages without the settings panel", async () => {
    vi.resetModules();
    const { useAppearanceSync } = await import("./appearance");
    function Page() {
      useAppearanceSync();
      return <p>合成页面</p>;
    }
    const meta = document.createElement("meta");
    meta.name = "theme-color";
    meta.content = "#f2f4f7";
    document.head.appendChild(meta);
    try {
      window.localStorage.setItem(appearanceStorageKey, JSON.stringify({ palette: "night", moduleGlass: true, dockSize: 100 }));
      render(<Page />);
      expect(document.documentElement).toHaveAttribute("data-palette", "night");
      expect(meta.content).toBe("#0c0f12");

      window.localStorage.setItem(appearanceStorageKey, JSON.stringify({ palette: "mist", moduleGlass: false, dockSize: 80 }));
      act(() => window.dispatchEvent(new StorageEvent("storage", { key: appearanceStorageKey })));
      expect(document.documentElement).toHaveAttribute("data-palette", "mist");
      expect(document.documentElement).not.toHaveClass("mod-glass");
      expect(document.documentElement.style.getPropertyValue("--dock-scale")).toBe("0.8");
      expect(meta.content).toBe("#f4f2ef");
    } finally {
      meta.remove();
    }
  });
});
