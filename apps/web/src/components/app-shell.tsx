"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { createContext, useContext, useEffect, useMemo, useState } from "react";

import { CommandPalette } from "@/components/command-palette";
import { QuickCapture } from "@/components/quick-capture";
import { Dock, primaryNavigation, utilityNavigation } from "@/components/spectrum/dock";
import { ToastProvider } from "@/components/spectrum/toasts";
import { useAppearanceSync } from "@/lib/appearance";
import { useWorkbench } from "@/lib/workbench-store";

const commandNavigation = [...primaryNavigation, ...utilityNavigation];

/** 手机顶部的页面名；嵌套页面（阅读页）带返回。 */
const phoneTitles: readonly { href: string; title: string; nested?: { title: string; back: string } }[] = [
  { href: "/", title: "眼科工作台" },
  { href: "/cases", title: "病例", nested: { title: "病例精读", back: "/cases" } },
  { href: "/learn", title: "学习", nested: { title: "疾病学习", back: "/learn" } },
  { href: "/projects", title: "项目" },
  { href: "/ward", title: "病房" },
  { href: "/calendar", title: "日程" },
  { href: "/review", title: "回顾" },
  { href: "/todo-list", title: "Todo List" },
  { href: "/inbox", title: "收件箱" },
  { href: "/settings", title: "设置" },
];

function phoneHeading(pathname: string) {
  if (pathname === "/") return { title: "眼科工作台", back: null as string | null };
  const match = phoneTitles.find(({ href }) => href !== "/" && (pathname === href || pathname.startsWith(`${href}/`)));
  if (!match) return { title: "Ophth", back: null };
  if (pathname !== match.href && match.nested) return { title: match.nested.title, back: match.nested.back };
  return { title: match.title, back: null };
}

type ShellContextValue = { readonly setDockAway: (away: boolean) => void };
const ShellContext = createContext<ShellContextValue>({ setDockAway: () => {} });

/** 首页详情展开时让停靠栏让开（滑到屏幕外）。 */
export function useShell() {
  return useContext(ShellContext);
}

export function AppShell({ children }: { children: ReactNode }) {
  const { hydrated, persistenceStatus, retryPersistence } = useWorkbench();
  useAppearanceSync();
  const pathname = usePathname();
  const isHome = pathname === "/";
  const heading = phoneHeading(pathname);
  const [isCaptureOpen, setIsCaptureOpen] = useState(false);
  const [isCommandOpen, setIsCommandOpen] = useState(false);
  const [dockAway, setDockAway] = useState(false);
  const shell = useMemo(() => ({ setDockAway }), []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return;
      // A page form, the phone navigation sheet or a home detail owns the keyboard until it closes.
      const hasOpenDialog = Array.from(document.querySelectorAll<HTMLElement>(
        '[role="dialog"][aria-modal="true"], dialog[open]',
      )).some((dialog) => dialog.getClientRects().length > 0);
      if (hasOpenDialog) {
        if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") event.preventDefault();
        return;
      }
      const target = event.target instanceof Element ? event.target : null;
      const isTyping = target?.closest("input, textarea, select, [contenteditable=true]");

      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setIsCommandOpen(true);
      }

      if (!isTyping && !event.metaKey && !event.ctrlKey && !event.altKey && event.key.toLowerCase() === "c") {
        event.preventDefault();
        setIsCaptureOpen(true);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <ShellContext.Provider value={shell}>
      <ToastProvider>
        <div className="app">
          <a className="skip-link" href="#main-content">跳到主内容</a>
          {/* 手机顶部的页面名（桌面隐藏）：放在 main 之前，是页面的 banner 区域。 */}
          <header className="mbar" aria-label="页面栏">
            {heading.back ? (
              <Link className="ibtn" href={heading.back} aria-label="返回">
                <ArrowLeft className="i" aria-hidden="true" />
              </Link>
            ) : null}
            <span className="mbar-t">{heading.title}</span>
          </header>
          <main id="main-content" className={isHome ? "main home" : "main"} tabIndex={-1}>

            {hydrated && persistenceStatus !== "saved" ? (
              <div className="notice persistence-notice" role="alert" aria-label="本机保存状态">
                <span>{persistenceStatus === "conflict"
                  ? "另一标签页已保存不同版本；本页更改仍保留在内存，尚未覆盖存储版本。"
                  : persistenceStatus === "recovery-needed"
                  ? "本地快照无法读取，当前内容仅保留在内存；原快照未覆盖。"
                  : "更改尚未保存到浏览器，当前内容仅保留在内存。"}</span>
                {persistenceStatus === "memory-only"
                  ? <button className="btn btn-sm btn-line" type="button" onClick={retryPersistence}>重试保存</button>
                  : <Link className="btn btn-sm btn-line" href="/settings">前往设置处理</Link>}
              </div>
            ) : null}

            {children}
          </main>
          <Dock away={dockAway} />

          <QuickCapture open={isCaptureOpen} onOpenChange={setIsCaptureOpen} />
          <CommandPalette
            open={isCommandOpen}
            onOpenChange={setIsCommandOpen}
            navigation={commandNavigation}
          />
        </div>
      </ToastProvider>
    </ShellContext.Provider>
  );
}
