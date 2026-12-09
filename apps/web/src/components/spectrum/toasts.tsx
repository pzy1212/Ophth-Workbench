"use client";

import { AlertTriangle, Check, Undo2 } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { prefersReducedMotion, springsFor } from "./motion";

/* 提示条：操作后在停靠栏上方出现；可撤销的操作带“撤销”。同一时间只显示一条，避免撤销按钮叠在一起。
   鼠标停在提示条上或焦点在里面时暂停计时，离开后再继续。 */

export type ToastInput = {
  readonly message: string;
  /** 默认表示完成；未能完成、只在内存里等需要留意的结果用 warn（琥珀色感叹号，不用绿色对勾）。 */
  readonly tone?: "ok" | "warn";
  readonly undo?: () => void;
  /** 被操作的元素已经不在了（例如删除）：把焦点交给“撤销”，键盘用户不会丢失位置。 */
  readonly focusUndo?: boolean;
};

type ToastItem = ToastInput & { readonly id: number };

type ToastContextValue = { readonly toast: (input: ToastInput | string) => void; readonly dismiss: () => void };

const ToastContext = createContext<ToastContextValue | null>(null);

const LIFETIME = 4600;

function ToastView({ item, onDone }: { item: ToastItem; onDone: (id: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const undoRef = useRef<HTMLButtonElement>(null);
  const timer = useRef(0);
  const paused = useRef(false);
  const gone = useRef(false);

  const leave = useCallback(() => {
    if (gone.current) return;
    gone.current = true;
    window.clearTimeout(timer.current);
    const el = ref.current;
    // 焦点在提示条里时不要丢到 body 上
    if (el && el.contains(document.activeElement)) document.getElementById("main-content")?.focus({ preventScroll: true });
    if (!el || prefersReducedMotion() || !el.animate) { onDone(item.id); return; }
    const a = el.animate([{ opacity: 1 }, { opacity: 0, transform: "translateY(8px) scale(.98)" }], { duration: 200, fill: "forwards" });
    a.onfinish = () => onDone(item.id);
  }, [item.id, onDone]);

  const arm = useCallback(() => {
    window.clearTimeout(timer.current);
    if (!paused.current) timer.current = window.setTimeout(leave, LIFETIME);
  }, [leave]);

  useEffect(() => {
    const el = ref.current;
    if (el && !prefersReducedMotion() && el.animate) {
      const { soft } = springsFor();
      el.animate([{ opacity: 0, transform: "translateY(14px) scale(.96)" }, { opacity: 1, transform: "none" }], { duration: 320, easing: soft.easing });
    }
    if (item.undo && item.focusUndo) undoRef.current?.focus({ preventScroll: true });
    arm();
    return () => window.clearTimeout(timer.current);
  }, [arm, item.focusUndo, item.undo]);

  const pause = () => { paused.current = true; window.clearTimeout(timer.current); };
  const resume = () => { paused.current = false; arm(); };

  return (
    <div
      ref={ref}
      className="toast2 frost"
      data-toast-id={item.id}
      onPointerEnter={pause}
      onPointerLeave={resume}
      onFocus={pause}
      onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node)) resume(); }}
    >
      {item.tone === "warn"
        ? <span className="ok-dot warn"><AlertTriangle className="i" aria-hidden="true" /></span>
        : <span className="ok-dot"><Check className="i" aria-hidden="true" /></span>}
      <span className="tm">{item.message}</span>
      {item.undo ? (
        <button
          ref={undoRef}
          type="button"
          onClick={() => {
            item.undo?.();
            leave();
          }}
        >
          <Undo2 className="i" aria-hidden="true" />撤销
        </button>
      ) : null}
    </div>
  );
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const seq = useRef(0);

  const toast = useCallback((input: ToastInput | string) => {
    const value = typeof input === "string" ? { message: input } : input;
    seq.current += 1;
    const id = seq.current;
    // 新的一条替换旧的：旧的直接移除（它的撤销已经过时）。
    setItems([{ ...value, id }]);
  }, []);

  const dismiss = useCallback(() => setItems([]), []);
  const onDone = useCallback((id: number) => setItems((current) => current.filter((t) => t.id !== id)), []);
  const value = useMemo(() => ({ toast, dismiss }), [toast, dismiss]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {items.map((item) => <ToastView key={item.id} item={item} onDone={onDone} />)}
      </div>
    </ToastContext.Provider>
  );
}

const noop: ToastContextValue = { toast: () => {}, dismiss: () => {} };

/** 不在提供者里时静默忽略（例如单独渲染的组件测试）。 */
export function useToast() {
  return useContext(ToastContext) ?? noop;
}

export type SavedToastInput = ToastInput & {
  /** 这条提示表示“已写入本机”：写入实际失败（只在内存里）时，改成如实提示，不说“已保存”。 */
  readonly claimsSaved?: boolean;
};

/**
 * 操作完成后的提示：等这次操作引起的重新渲染之后再发出，这样能读到最新的本机保存状态。
 * 本机写入失败时，外壳顶部已有醒目的提示；这里的提示条也不再说“已保存”。
 */
export function useActionToast(persistenceStatus: string) {
  const { toast } = useToast();
  const queue = useRef<SavedToastInput[]>([]);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!queue.current.length) return;
    const last = queue.current[queue.current.length - 1]!;
    queue.current = [];
    if (last.claimsSaved && persistenceStatus !== "saved") toast({ ...last, tone: "warn", message: "当前更改仅保留在页面内存，尚未保存到浏览器。" });
    else toast(last);
  }, [tick, persistenceStatus, toast]);
  return useCallback((input: SavedToastInput | string) => {
    queue.current.push(typeof input === "string" ? { message: input } : input);
    setTick((value) => value + 1);
  }, []);
}
