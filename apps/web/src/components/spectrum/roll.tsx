"use client";

import { useEffect, useState } from "react";

type Column = { key: number; digit: number; state: "in" | "new" | "gone" };

/** 位数右对齐：key 是“从个位数起第几位”，位数变化时个位那一列保持同一个元素，才能滚动。 */
function columnsFor(text: string): Column[] {
  return text.split("").map((ch, i, all) => ({ key: all.length - 1 - i, digit: Number(ch), state: "in" as const }));
}

function nextColumns(current: readonly Column[], text: string): Column[] {
  const next = columnsFor(text);
  const nextKeys = new Set(next.map((c) => c.key));
  const known = new Set(current.filter((c) => c.state !== "gone").map((c) => c.key));
  const merged: Column[] = next.map((c) => (known.size && !known.has(c.key) ? { ...c, state: "new" } : c));
  // 消失的高位：先保留，滚回 0 并收拢，再移除。
  const gone = current
    .filter((c) => !nextKeys.has(c.key) && c.state !== "gone")
    .map((c) => ({ ...c, digit: 0, state: "gone" as const }));
  return [...gone, ...merged].sort((a, b) => b.key - a.key);
}

/**
 * 里程表式数字：数字变化时每一位纵向滚到新值，个位先动、高位依次延后；
 * 多出的位从宽度 0 长出，消失的位收拢后移除。非数字内容直接显示。
 * 读屏只读到完整数值（视觉列 aria-hidden）。
 */
export function Roll({ value, className }: { value: number | string; className?: string }) {
  const text = String(value);
  const numeric = /^\d+$/.test(text);
  const [shown, setShown] = useState(text);
  const [columns, setColumns] = useState<Column[]>(() => (numeric ? columnsFor(text) : []));

  // 新值到达：渲染时就换好列（不等 effect，避免先闪旧值）；新长出的位先标成 new，下一帧再展开。
  if (shown !== text) {
    setShown(text);
    setColumns(numeric ? nextColumns(columns, text) : []);
  }

  useEffect(() => {
    if (columns.some((c) => c.state === "new")) {
      const raf = requestAnimationFrame(() => {
        setColumns((current) => current.map((c) => (c.state === "new" ? { ...c, state: "in" } : c)));
      });
      return () => cancelAnimationFrame(raf);
    }
    if (columns.some((c) => c.state === "gone")) {
      const timer = window.setTimeout(() => {
        setColumns((current) => current.filter((c) => c.state !== "gone"));
      }, 520);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [columns]);

  const cls = className ? `rl ${className}` : "rl";
  if (!numeric) {
    return (
      <span className={cls}>
        <span className="vh">{text}</span>
        <span className="rl-v" aria-hidden="true">{text}</span>
      </span>
    );
  }
  const live = columns.filter((c) => c.state !== "gone");
  return (
    <span className={cls}>
      <span className="vh">{text}</span>
      <span className="rl-v" aria-hidden="true">
        {columns.map((column) => {
          const fromRight = column.key;
          const stateClass = column.state === "new" ? " is-new" : column.state === "gone" ? " is-gone" : "";
          return (
            <span className={`rl-d${stateClass}`} key={column.key}>
              {/* 0–9 的竖条由 CSS 生成内容绘制：文本、复制与读屏都只得到上面的完整数值。 */}
              <span
                className="rl-s"
                style={{
                  // 新长出的位先停在 0，展开时再滚到目标数字
                  transform: `translateY(${column.state === "new" ? 0 : -column.digit * 10}%)`,
                  transitionDelay: column.state === "gone" ? "0ms" : `${Math.min(fromRight, live.length) * 45}ms`,
                }}
              />
            </span>
          );
        })}
      </span>
    </span>
  );
}
