/**
 * 外观偏好只保存在本机浏览器，不进入工作台快照，也不参与同步。
 * 首屏由根布局里的内联脚本先把配色写到 <html>，避免先闪一下默认配色。
 * 这个文件不带 "use client"：根布局（服务端组件）要直接读到首屏脚本的字符串。
 */
export const appearanceStorageKey = "ophth-workbench:appearance:v1";

export const paletteIds = ["spectrum", "mist", "sand", "celadon", "night"] as const;
export type PaletteId = (typeof paletteIds)[number];

export type PaletteOption = {
  readonly id: PaletteId;
  readonly label: string;
  /** 缩略样所用颜色：画布、卡片、文字与五种模块色。 */
  readonly swatch: {
    readonly bg: string;
    readonly card: string;
    readonly ink: string;
    readonly colors: readonly [string, string, string, string, string];
  };
};

export const paletteOptions: readonly PaletteOption[] = [
  { id: "spectrum", label: "光谱", swatch: { bg: "#f2f4f7", card: "#ffffff", ink: "#181b20", colors: ["#0fb6ac", "#ea6c5a", "#7192f4", "#f5a420", "#a780e6"] } },
  { id: "mist", label: "雾色", swatch: { bg: "#f4f2ef", card: "#fefdfa", ink: "#25221f", colors: ["#77aaa3", "#c98d84", "#8d9ec8", "#ba9869", "#a496bf"] } },
  { id: "sand", label: "暖砂", swatch: { bg: "#f5efe7", card: "#fffdf9", ink: "#29211b", colors: ["#7aaa9c", "#d9856b", "#8e9ec5", "#c29653", "#ae94b4"] } },
  { id: "celadon", label: "青瓷", swatch: { bg: "#ecf5f2", card: "#fbfefd", ink: "#142024", colors: ["#66aea2", "#d58487", "#7e9fda", "#bc9956", "#9f96cd"] } },
  { id: "night", label: "夜航", swatch: { bg: "#0c0f12", card: "#14171b", ink: "#ebedef", colors: ["#37b6a9", "#ef7866", "#7e9af7", "#d29120", "#ae8aea"] } },
];

export const dockSizeLimits = { min: 80, max: 140, step: 5 } as const;
export const landscapeDockWidthLimits = { min: 50, max: 100, step: 1 } as const;

export type Appearance = {
  readonly palette: PaletteId;
  readonly moduleGlass: boolean;
  readonly dockSize: number;
  readonly landscapeDockWidth: number;
};

export const defaultAppearance: Appearance = { palette: "spectrum", moduleGlass: true, dockSize: 100, landscapeDockWidth: 67 };

function parsePercentage(value: unknown, { min, max, step }: { min: number; max: number; step: number }, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) return fallback;
  return Math.round(value / step) * step;
}

export function parseDockSize(value: unknown): number {
  return parsePercentage(value, dockSizeLimits, defaultAppearance.dockSize);
}

export function parseLandscapeDockWidth(value: unknown): number {
  return parsePercentage(value, landscapeDockWidthLimits, defaultAppearance.landscapeDockWidth);
}

function isPaletteId(value: unknown): value is PaletteId {
  return typeof value === "string" && (paletteIds as readonly string[]).includes(value);
}

export function parseAppearance(raw: string | null): Appearance {
  if (!raw) return defaultAppearance;
  try {
    const value = JSON.parse(raw) as Partial<Record<keyof Appearance, unknown>> | null;
    if (!value || typeof value !== "object") return defaultAppearance;
    return {
      palette: isPaletteId(value.palette) ? value.palette : defaultAppearance.palette,
      moduleGlass: typeof value.moduleGlass === "boolean" ? value.moduleGlass : defaultAppearance.moduleGlass,
      dockSize: parseDockSize(value.dockSize),
      landscapeDockWidth: parseLandscapeDockWidth(value.landscapeDockWidth),
    };
  } catch {
    return defaultAppearance;
  }
}

const paletteThemeColors = Object.fromEntries(paletteOptions.map((option) => [option.id, option.swatch.bg])) as Record<PaletteId, string>;

/** 与 parseAppearance 一致的首屏脚本：在 <head> 中同步执行，读不到存储时保持默认。 */
export const appearanceBootScript = `(function () {
  function readPercentage(value, limits, fallback) {
    if (typeof value !== "number" || !Number.isFinite(value) || value < limits.min || value > limits.max) return fallback;
    return Math.round(value / limits.step) * limits.step;
  }
  var root = document.documentElement;
  var appearance = ${JSON.stringify(defaultAppearance)};
  var paletteColors = ${JSON.stringify(paletteThemeColors)};
  try {
    var saved = JSON.parse(localStorage.getItem(${JSON.stringify(appearanceStorageKey)}) || "null");
    if (saved && typeof saved === "object") {
      if (typeof saved.palette === "string" && Object.prototype.hasOwnProperty.call(paletteColors, saved.palette)) appearance.palette = saved.palette;
      if (typeof saved.moduleGlass === "boolean") appearance.moduleGlass = saved.moduleGlass;
      appearance.dockSize = readPercentage(saved.dockSize, ${JSON.stringify(dockSizeLimits)}, appearance.dockSize);
      appearance.landscapeDockWidth = readPercentage(saved.landscapeDockWidth, ${JSON.stringify(landscapeDockWidthLimits)}, appearance.landscapeDockWidth);
    }
  } catch {}
  if (appearance.palette !== "spectrum") root.setAttribute("data-palette", appearance.palette);
  if (appearance.moduleGlass) root.classList.add("mod-glass");
  root.style.setProperty("--dock-scale", String(appearance.dockSize / 100));
  root.style.setProperty("--landscape-dock-width", String(appearance.landscapeDockWidth / 100));
  var meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = paletteColors[appearance.palette];
})();`;
