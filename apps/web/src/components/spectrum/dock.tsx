"use client";

import { Menu, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ComponentType } from "react";

import {
  CalendarMark, CaseMark, FullscreenMark, InboxMark, LearnMark, ProjectMark, ReviewMark,
  SettingsMark, TodayMark, TodoMark, WardMark, type NavigationIconProps,
} from "@/components/navigation-icons";
import { useDialog } from "@/lib/use-dialog";
import { useAppearance } from "@/lib/appearance";

import { initGlass, type GlassHandle } from "./liquid-glass";
import { prefersReducedMotion } from "./motion";
import { useToast } from "./toasts";

export type NavItem = {
  readonly href: string;
  readonly label: string;
  readonly localizedLabel: string;
  readonly module: string;
  readonly icon: ComponentType<NavigationIconProps>;
  /** 紧凑停靠栏直接显示的四项。 */
  readonly phone?: boolean;
};

export const primaryNavigation: readonly NavItem[] = [
  { href: "/", label: "Today", localizedLabel: "首页", module: "m-home", icon: TodayMark, phone: true },
  { href: "/cases", label: "Case", localizedLabel: "病例", module: "m-case", icon: CaseMark },
  { href: "/learn", label: "Learn", localizedLabel: "学习", module: "m-learn", icon: LearnMark },
  { href: "/projects", label: "Projects", localizedLabel: "项目管理", module: "m-proj", icon: ProjectMark, phone: true },
  { href: "/ward", label: "Ward", localizedLabel: "病房", module: "m-ward", icon: WardMark, phone: true },
  { href: "/calendar", label: "Calendar", localizedLabel: "日程管理", module: "m-cal", icon: CalendarMark, phone: true },
  { href: "/review", label: "Review", localizedLabel: "回顾", module: "m-rev", icon: ReviewMark },
  { href: "/todo-list", label: "Todo List", localizedLabel: "待办清单", module: "m-todo", icon: TodoMark },
];

export const utilityNavigation: readonly NavItem[] = [
  { href: "/inbox", label: "Inbox", localizedLabel: "收件箱", module: "m-inbox", icon: InboxMark },
  { href: "/settings", label: "Settings", localizedLabel: "设置", module: "m-set", icon: SettingsMark },
];

export function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
}

/* 悬停放大（仿 macOS Dock）。每一帧：
   1. 按指针在“静止布局”里的位置算出各图标尺寸（高斯曲线，强度 s 在进入 / 离开时平滑升降）；
   2. 把整条栏平移，让指针下面的那一点始终留在指针下面。
   放大中心、指针和名称提示三者同步，栏变宽时图标不会从指针下溜走。全部由 rAF 驱动，不用 CSS 过渡。 */
function magnify(dock: HTMLElement, glass: GlassHandle | null) {
  const fine = window.matchMedia?.("(hover: hover) and (pointer: fine)").matches;
  if (!fine || prefersReducedMotion()) return () => {};
  let sigma = 66;
  let base = 46;
  let maxSize = 78;
  let items: HTMLElement[] = [];
  let rest: { left: number; width: number; viewportWidth: number; spans: [number, number][] } | null = null;
  let px = 0;
  let s = 0;
  let aim = 0;
  let raf = 0;
  let last = 0;
  const measure = () => {
    // 只在完全静止时量一次：后续每一帧仅用纯算术推导位置与总宽，避免强制同步回流。
    items = Array.from(dock.querySelectorAll<HTMLElement>(".dock-i")).filter((it) => it.offsetParent !== null);
    const d = dock.getBoundingClientRect();
    rest = {
      left: d.left,
      width: d.width,
      viewportWidth: window.innerWidth,
      spans: items.map((item) => {
        const rect = item.getBoundingClientRect();
        return [rect.left - d.left, rect.right - d.left];
      }),
    };
    base = items[0]?.getBoundingClientRect().width || 46;
    maxSize = base * (78 / 46);
    sigma = base * (66 / 46);
  };
  const layout = () => {
    if (!rest) return;
    const u = px - rest.left;
    const weights = rest.spans.map((sp) => {
      const d = u - (sp[0] + sp[1]) / 2;
      return Math.exp(-(d * d) / (2 * sigma * sigma));
    });
    const growth = Math.min(maxSize - base, Math.max(0, rest.viewportWidth - 24 - rest.width) / (weights.reduce((sum, weight) => sum + weight, 0) || 1));
    const widths = rest.spans.map((sp, i) => {
      const restW = sp[1] - sp[0];
      return s === 0 ? restW : base + growth * s * (weights[i] ?? 0);
    });
    let totalDelta = 0;
    const beforeDelta: number[] = [];
    rest.spans.forEach((sp, i) => {
      beforeDelta.push(totalDelta);
      totalDelta += (widths[i] ?? 0) - (sp[1] - sp[0]);
    });
    items.forEach((it, i) => {
      it.style.setProperty("--sz", `${(widths[i] ?? base).toFixed(2)}px`);
    });
    // 锚点：静止时指针所在的那一点；落在图标之间时取最近图标的边，并保留指针与它的距离
    let k = 0;
    let best = Infinity;
    rest.spans.forEach((sp, i) => {
      const dist = u < sp[0] ? sp[0] - u : u > sp[1] ? u - sp[1] : 0;
      if (dist < best) { best = dist; k = i; }
    });
    const sp = rest.spans[k];
    const widthK = widths[k];
    if (!sp || widthK === undefined) return;
    const restWidthK = sp[1] - sp[0];
    const f = restWidthK > 0 ? Math.max(0, Math.min(1, (u - sp[0]) / restWidthK)) : 0;
    const off = u - (sp[0] + f * restWidthK);
    const nextWidth = rest.width + totalDelta;
    const restCenter = rest.left + rest.width / 2;
    const itemRelLeft = sp[0] + (beforeDelta[k] ?? 0);
    let dx = (px - off) - (restCenter - nextWidth / 2 + itemRelLeft + f * widthK);
    const leftBound = restCenter - nextWidth / 2 + dx;
    const rightBound = leftBound + nextWidth;
    if (leftBound < 12) dx += 12 - leftBound;
    else if (rightBound > rest.viewportWidth - 12) dx += rest.viewportWidth - 12 - rightBound;
    dock.style.transform = `translateX(calc(-50% + ${dx.toFixed(2)}px))`;
    glass?.follow(80);
  };
  const frame = (now: number) => {
    raf = 0;
    const dt = Math.min(1 / 30, Math.max(0, now - last) / 1000);
    last = now;
    s += (aim - s) * (1 - Math.exp(-dt * 14));
    if (Math.abs(aim - s) < 0.003) s = aim;
    layout();
    if (s !== aim) { raf = requestAnimationFrame(frame); return; }
    if (s === 0) {
      // 完全收回：清掉内联尺寸和位移，交还给 CSS
      items.forEach((it) => it.style.removeProperty("--sz"));
      dock.style.transform = "";
      dock.classList.remove("is-mag");
    }
  };
  const kick = () => {
    if (raf) return;
    last = performance.now();
    raf = requestAnimationFrame(frame);
  };
  const onEnter = (event: PointerEvent) => {
    if (dock.classList.contains("is-away") || event.pointerType === "touch" || getComputedStyle(dock).flexDirection === "column") return;
    if (s === 0 || !rest) measure();
    px = event.clientX;
    aim = 1;
    dock.classList.add("is-hover", "is-mag");
    kick();
  };
  const onMove = (event: PointerEvent) => {
    if (!rest || aim === 0) return;
    px = event.clientX;
    kick();
  };
  const onLeave = () => {
    aim = 0;
    dock.classList.remove("is-hover");
    kick();
    glass?.follow(500);
  };
  const onResize = () => {
    cancelAnimationFrame(raf);
    raf = 0;
    rest = null;
    s = aim = 0;
    items.forEach((it) => it.style.removeProperty("--sz"));
    dock.style.transform = "";
    dock.classList.remove("is-mag", "is-hover");
    glass?.follow(80);
  };
  dock.addEventListener("pointerenter", onEnter);
  dock.addEventListener("pointermove", onMove);
  dock.addEventListener("pointerleave", onLeave);
  window.addEventListener("resize", onResize);
  return () => {
    cancelAnimationFrame(raf);
    dock.removeEventListener("pointerenter", onEnter);
    dock.removeEventListener("pointermove", onMove);
    dock.removeEventListener("pointerleave", onLeave);
    window.removeEventListener("resize", onResize);
    items.forEach((it) => it.style.removeProperty("--sz"));
    dock.style.transform = "";
    dock.classList.remove("is-mag", "is-hover");
  };
}

function DockLink({ item, pathname }: { item: NavItem; pathname: string }) {
  const Icon = item.icon;
  const active = isActive(pathname, item.href);
  return (
    <Link
      href={item.href}
      className={`dock-i ${item.module}${item.phone ? "" : " dk-opt"}`}
      aria-label={item.label}
      aria-current={active ? "page" : undefined}
    >
      <span className="dock-tile"><Icon className="g" size={24} /></span>
      <span className="dock-tip" aria-hidden="true">{item.label}</span>
    </Link>
  );
}

function subscribeToFullscreen(onChange: () => void) {
  document.addEventListener("fullscreenchange", onChange);
  return () => document.removeEventListener("fullscreenchange", onChange);
}

function getFullscreenMode() {
  if (document.fullscreenElement === document.documentElement) return "fullscreen";
  if (document.fullscreenEnabled && typeof document.documentElement.requestFullscreen === "function" &&
      typeof document.exitFullscreen === "function") return "windowed";
  return "unavailable";
}

/** 液态玻璃停靠栏，紧凑布局通过“更多”访问其余模块。 */
export function Dock({ away = false, sourceId = "main-content" }: { away?: boolean; sourceId?: string }) {
  const pathname = usePathname();
  const { appearance } = useAppearance();
  const { toast } = useToast();
  const fullscreenMode = useSyncExternalStore(subscribeToFullscreen, getFullscreenMode, () => "unavailable");
  const isFullscreen = fullscreenMode === "fullscreen";
  const fullscreenLabel = isFullscreen ? "退出全屏" : "进入全屏";
  const dockRef = useRef<HTMLElement>(null);
  const moreRef = useRef<HTMLButtonElement>(null);
  const focusAfterUnfold = useRef<HTMLElement | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const sheetRef = useRef<HTMLElement>(null);
  const closeSheet = useCallback(() => setSheetOpen(false), []);
  useDialog(sheetOpen, sheetRef, closeSheet);

  useEffect(() => {
    if (!sheetOpen) {
      focusAfterUnfold.current?.focus({ preventScroll: true });
      focusAfterUnfold.current = null;
      return;
    }
    const more = moreRef.current;
    const dock = dockRef.current;
    if (!more || !dock) return;
    const closeIfExpanded = () => {
      if (getComputedStyle(more).display !== "none") return;
      // CSS 已把入口从面板移到停靠栏，键盘焦点随同一个入口移动。
      const href = document.activeElement?.closest("a[href]")?.getAttribute("href");
      const visibleLinks = Array.from(dock.querySelectorAll<HTMLAnchorElement>("a[href]")).filter((link) => getComputedStyle(link).display !== "none");
      focusAfterUnfold.current = visibleLinks.find((link) => link.getAttribute("href") === href)
        ?? visibleLinks.find((link) => link.getAttribute("aria-current") === "page") ?? visibleLinks[0] ?? null;
      closeSheet();
    };
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(closeIfExpanded) : null;
    observer?.observe(more);
    window.addEventListener("resize", closeIfExpanded);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", closeIfExpanded);
    };
  }, [sheetOpen, closeSheet]);

  async function toggleFullscreen() {
    const exiting = document.fullscreenElement === document.documentElement;
    try {
      if (exiting) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen({ navigationUI: "hide" });
      closeSheet();
    } catch {
      toast({ message: exiting ? "浏览器未能退出全屏，请重试。" : "浏览器未能进入全屏，请重试。", tone: "warn" });
    }
  }

  useEffect(() => {
    const dock = dockRef.current;
    if (!dock) return;
    const glass = initGlass(dock, document.getElementById(sourceId));
    const stop = magnify(dock, glass);
    return () => {
      stop();
      glass?.dispose();
    };
  }, [sourceId, appearance.dockSize]);

  useEffect(() => {
    dockRef.current?.classList.toggle("is-away", away);
  }, [away]);

  return (
    <>
      <nav ref={dockRef} className="dock lg" aria-label="主导航" inert={away}>
        <span className="lg-lens" aria-hidden="true" />
        <span className="lg-frost" aria-hidden="true" />
        {primaryNavigation.map((item) => <DockLink key={item.href} item={item} pathname={pathname} />)}
        <span className="dock-sep dk-opt" aria-hidden="true" />
        {utilityNavigation.map((item) => <DockLink key={item.href} item={item} pathname={pathname} />)}
        {fullscreenMode !== "unavailable" ? (
          <button type="button" className="dock-i m-set dk-opt" aria-label={fullscreenLabel} onClick={toggleFullscreen}>
            <span className="dock-tile"><FullscreenMark className="g" size={24} fullscreen={isFullscreen} /></span>
            <span className="dock-tip" aria-hidden="true">{fullscreenLabel}</span>
          </button>
        ) : null}
        <button
          ref={moreRef}
          type="button"
          className="dock-i m-set dock-more"
          aria-label="更多"
          aria-haspopup="dialog"
          aria-expanded={sheetOpen}
          onClick={() => setSheetOpen(true)}
        >
          <span className="dock-tile"><Menu className="i" aria-hidden="true" /></span>
          <span className="dock-tip" aria-hidden="true">更多</span>
        </button>
      </nav>

      {sheetOpen ? (
        <div className="mm-scrim" role="presentation" onMouseDown={closeSheet}>
          <section
            ref={sheetRef}
            className="sheet-m glass"
            role="dialog"
            aria-modal="true"
            aria-label="全部导航"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className="grab" aria-hidden="true" />
            <div className="mm-h">
              <h2>前往</h2>
              <button data-autofocus className="ibtn boxed" type="button" onClick={closeSheet} aria-label="关闭导航">
                <X className="i" aria-hidden="true" />
              </button>
            </div>
            <nav className="mm-grid" aria-label="主模块">
              {primaryNavigation.map((item) => {
                const Icon = item.icon;
                return (
                  <Link key={item.href} href={item.href} className={item.module} aria-current={isActive(pathname, item.href) ? "page" : undefined} onClick={closeSheet}>
                    <span className="mchip"><Icon className="g" size={24} /></span>{item.label}
                  </Link>
                );
              })}
            </nav>
            <div className="mm-sep" aria-hidden="true" />
            <nav className="mm-grid" aria-label="工具">
              {utilityNavigation.map((item) => {
                const Icon = item.icon;
                return (
                  <Link key={item.href} href={item.href} className={item.module} aria-current={isActive(pathname, item.href) ? "page" : undefined} onClick={closeSheet}>
                    <span className="mchip"><Icon className="g" size={24} /></span>{item.label}
                  </Link>
                );
              })}
              {fullscreenMode !== "unavailable" ? (
                <button type="button" className="m-set" onClick={toggleFullscreen}>
                  <span className="mchip"><FullscreenMark className="g" size={24} fullscreen={isFullscreen} /></span>
                  {fullscreenLabel}
                </button>
              ) : null}
            </nav>
          </section>
        </div>
      ) : null}
    </>
  );
}
