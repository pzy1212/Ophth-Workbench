"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";

import {
  appearanceStorageKey, defaultAppearance, paletteOptions, parseAppearance, parseDockSize, parseLandscapeDockWidth,
  type Appearance, type PaletteId,
} from "./appearance-shared";

export {
  appearanceStorageKey, defaultAppearance, dockSizeLimits, landscapeDockWidthLimits, paletteIds, paletteOptions, parseAppearance,
  type Appearance, type PaletteId, type PaletteOption,
} from "./appearance-shared";

export function applyAppearance(appearance: Appearance) {
  const root = document.documentElement;
  if (appearance.palette === "spectrum") root.removeAttribute("data-palette");
  else root.setAttribute("data-palette", appearance.palette);
  root.classList.toggle("mod-glass", appearance.moduleGlass);
  root.style.setProperty("--dock-scale", String(appearance.dockSize / 100));
  root.style.setProperty("--landscape-dock-width", String(appearance.landscapeDockWidth / 100));
  const swatch = paletteOptions.find((option) => option.id === appearance.palette)?.swatch;
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (meta && swatch) meta.content = swatch.bg;
}

/* 本机存储里的一份小状态：多个组件、多个标签页共用；写不进去时只在本页内存里生效。 */
const listeners = new Set<() => void>();
let cache: { raw: string | null; value: Appearance } | null = null;
let memoryOnly: Appearance | null = null;

function readRaw(): string | null {
  try {
    return window.localStorage.getItem(appearanceStorageKey);
  } catch {
    return null;
  }
}

function getSnapshot(): Appearance {
  if (memoryOnly) return memoryOnly;
  const raw = readRaw();
  if (cache && cache.raw === raw) return cache.value;
  cache = { raw, value: parseAppearance(raw) };
  return cache.value;
}

function getServerSnapshot(): Appearance {
  return defaultAppearance;
}

function subscribe(callback: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key !== appearanceStorageKey && event.key !== null) return;
    // 另一个标签页改了外观：本页的 <html> 跟着换。
    memoryOnly = null;
    applyAppearance(getSnapshot());
    callback();
  };
  listeners.add(callback);
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(callback);
    window.removeEventListener("storage", onStorage);
  };
}

function writeAppearance(next: Appearance) {
  try {
    window.localStorage.setItem(appearanceStorageKey, JSON.stringify(next));
    memoryOnly = null;
  } catch {
    memoryOnly = next;
  }
  applyAppearance(next);
  listeners.forEach((listener) => listener());
}

/** 外壳在每个页面调用：首屏挂载和另一个标签页改外观时，同步 <html> 与 theme-color。 */
export function useAppearanceSync() {
  useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  useEffect(() => {
    applyAppearance(getSnapshot());
  }, []);
}

export function useAppearance() {
  const appearance = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const setPalette = useCallback((palette: PaletteId) => writeAppearance({ ...getSnapshot(), palette }), []);
  const setModuleGlass = useCallback((moduleGlass: boolean) => writeAppearance({ ...getSnapshot(), moduleGlass }), []);
  const setDockSize = useCallback((dockSize: number) => writeAppearance({ ...getSnapshot(), dockSize: parseDockSize(dockSize) }), []);
  const setLandscapeDockWidth = useCallback((width: number) => {
    writeAppearance({ ...getSnapshot(), landscapeDockWidth: parseLandscapeDockWidth(width) });
  }, []);
  return { appearance, setPalette, setModuleGlass, setDockSize, setLandscapeDockWidth };
}
