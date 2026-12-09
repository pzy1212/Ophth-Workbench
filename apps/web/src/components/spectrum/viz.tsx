"use client";

import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";

import { springsFor, tween, type Tween } from "./motion";
import { Roll } from "./roll";

/* 「光谱」的小型可视化：颜色一律引用 CSS 变量（例如 leaf-500），数据变化时平滑过渡到新值，不重绘整页。 */

const cssColor = (name: string) => `var(--${name})`;

function arcPath(cx: number, cy: number, r: number, from: number, to: number) {
  const point = (angle: number): [number, number] => {
    const rad = ((angle - 90) * Math.PI) / 180;
    return [cx + r * Math.cos(rad), cy + r * Math.sin(rad)];
  };
  const a = point(from);
  const b = point(to);
  return `M${a[0].toFixed(2)} ${a[1].toFixed(2)} A${r} ${r} 0 ${to - from > 180 ? 1 : 0} 1 ${b[0].toFixed(2)} ${b[1].toFixed(2)}`;
}

function ringPath(c: number, r: number, frac: number) {
  const f = Math.max(0, Math.min(1, frac));
  if (f <= 0.0005) return "";
  if (f >= 0.9995) return `${arcPath(c, c, r, 0, 180)} ${arcPath(c, c, r, 180, 359.99).replace(/^M[^A]+/, "")}`;
  return arcPath(c, c, r, 0, 360 * f);
}

/** 在 rAF 里把一组数从旧值插值到新值；首次渲染直接是终值。 */
function useTweenedValues(target: readonly number[]) {
  const [values, setValues] = useState<readonly number[]>(target);
  const [goal, setGoal] = useState<readonly number[]>(target);
  const current = useRef<readonly number[]>(target);
  const anim = useRef<Tween | null>(null);
  const key = target.join("|");
  if (goal.join("|") !== key) setGoal(target);

  useEffect(() => {
    const from = current.current.slice();
    const to = goal;
    while (from.length < to.length) from.push(0);
    anim.current?.cancel();
    const { soft } = springsFor();
    anim.current = tween({
      duration: soft.duration,
      ease: soft.fn,
      update: (p) => {
        const next = to.map((v, i) => (from[i] ?? 0) + (v - (from[i] ?? 0)) * p);
        current.current = next;
        setValues(next);
      },
    });
    return () => anim.current?.cancel();
  }, [goal]);

  return values;
}

/* ---------- 同心环（虹膜意象，中心可画“瞳孔”） ---------- */
export type RingSpec = { readonly value: number; readonly max: number; readonly color: string };

export function Rings({
  size = 140, stroke = 12, gap = 4, rings, pupil = false, children, className,
}: {
  size?: number; stroke?: number; gap?: number; rings: readonly RingSpec[]; pupil?: boolean;
  children?: React.ReactNode; className?: string;
}) {
  const fracs = useTweenedValues(rings.map((r) => (r.max > 0 ? r.value / r.max : 0)));
  const c = size / 2;
  const outer = c - stroke / 2;
  const arcs = rings.map((ring, i) => ({ ring, radius: outer - i * (stroke + gap), frac: fracs[i] ?? 0 }));
  const inner = outer - rings.length * (stroke + gap);
  const pupilR = Math.max(5, inner + stroke / 2 - gap);
  return (
    <span className={className ? `ring-box ${className}` : "ring-box"}>
      <svg className="viz-svg" viewBox={`0 0 ${size} ${size}`} width={size} height={size} aria-hidden="true">
        {arcs.map(({ ring, radius, frac }, i) => (
          <g key={i}>
            <circle cx={c} cy={c} r={radius} fill="none" strokeWidth={stroke} style={{ stroke: cssColor(`${ring.color}-100`) }} />
            <path d={ringPath(c, radius, frac)} fill="none" strokeWidth={stroke} strokeLinecap="round" style={{ stroke: cssColor(`${ring.color}-500`) }} />
          </g>
        ))}
        {pupil ? (
          <>
            <circle cx={c} cy={c} r={pupilR} style={{ fill: "var(--ink)" }} />
            <circle cx={c - pupilR * 0.32} cy={c - pupilR * 0.32} r={Math.max(1.6, pupilR * 0.2)} style={{ fill: "#fff", opacity: 0.9 }} />
          </>
        ) : null}
      </svg>
      {children}
    </span>
  );
}

/* ---------- 环形分段 ---------- */
export type DonutPart = { readonly value: number; readonly color: string };

export function Donut({ size = 120, stroke = 14, gapDeg = 3, parts, children, className }: {
  size?: number; stroke?: number; gapDeg?: number; parts: readonly DonutPart[]; children?: React.ReactNode; className?: string;
}) {
  const values = useTweenedValues(parts.map((p) => p.value));
  const c = size / 2;
  const r = c - stroke / 2;
  const total = values.reduce((sum, v) => sum + Math.max(0, v), 0);
  let start = 0;
  const arcs: { d: string; color: string }[] = [];
  if (total > 0.0001) {
    values.forEach((raw, i) => {
      const v = Math.max(0, raw);
      if (v <= 0.0001) return;
      const sweep = (360 * v) / total;
      const g = sweep > gapDeg * 2 ? gapDeg / 2 : 0;
      const from = start + g;
      const to = start + sweep - g;
      if (to - from > 0.3) arcs.push({ d: arcPath(c, c, r, from, Math.min(to, from + 359.6)), color: parts[i]?.color ?? "slate-400" });
      start += sweep;
    });
  }
  return (
    <span className={className ? `ring-box ${className}` : "ring-box"}>
      <svg className="viz-svg" viewBox={`0 0 ${size} ${size}`} width={size} height={size} aria-hidden="true">
        <circle cx={c} cy={c} r={r} fill="none" strokeWidth={stroke} style={{ stroke: "var(--bg2)" }} />
        <g>{arcs.map((arc, i) => <path key={i} d={arc.d} fill="none" strokeWidth={stroke} style={{ stroke: cssColor(arc.color) }} />)}</g>
      </svg>
      {children}
    </span>
  );
}

/* ---------- 堆叠柱：按 key 对齐，列可以增删并平滑过渡 ---------- */
export type StackSeries = { readonly name: string; readonly color: string; readonly values: readonly number[] };

type StackProps = {
  height?: number;
  keys: readonly string[];
  labels: readonly string[];
  series: readonly StackSeries[];
  max?: number;
  showTotals?: boolean;
  /** 柱顶数字：默认是各段之和；一条记录可能有两个角色时，传入实际例数。 */
  totals?: readonly number[];
  highlight?: number | null;
  showLabel?: readonly boolean[];
  /** 可点选的列（例如病房：点某一天只看那个星期几）。 */
  pickable?: boolean;
  picked?: readonly number[];
  dim?: readonly number[];
  pickLabels?: readonly string[];
  onPick?: (index: number) => void;
  className?: string;
  ariaLabel?: string;
};

type ColMemo = { label: string; segs: number[]; total: number };
type ColState = { key: string; phase: "in" | "enter" | "leave"; memo?: ColMemo };
type StackSnapshot = { keys: readonly string[]; labels: readonly string[]; series: readonly StackSeries[] };

export function StackBars({
  height = 140, keys, labels, series, max, showTotals = true, totals: totalsOverride, highlight = null, showLabel,
  pickable = false, picked = [], dim = [], pickLabels, onPick, className, ariaLabel,
}: StackProps) {
  const [cols, setCols] = useState<ColState[]>(() => keys.map((key) => ({ key, phase: "in" })));
  // 上一次的数据：列离场时用它定住原来的柱高，淡出时不塌。
  const signature = JSON.stringify([keys, labels, series.map((s) => s.values)]);
  const [previous, setPrevious] = useState<{ signature: string; data: StackSnapshot }>({ signature, data: { keys, labels, series } });
  if (previous.signature !== signature) {
    if (previous.data.keys.join("|") !== keys.join("|")) setCols((current) => mergeCols(current, keys, previous.data));
    setPrevious({ signature, data: { keys, labels, series } });
  }

  useEffect(() => {
    if (cols.some((c) => c.phase === "enter")) {
      const raf = requestAnimationFrame(() => setCols((current) => current.map((c) => (c.phase === "enter" ? { ...c, phase: "in" } : c))));
      return () => cancelAnimationFrame(raf);
    }
    if (cols.some((c) => c.phase === "leave")) {
      const timer = window.setTimeout(() => setCols((current) => current.filter((c) => c.phase !== "leave")), 700);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [cols]);

  const sums = keys.map((_, i) => series.reduce((sum, s) => sum + (s.values[i] || 0), 0));
  const totals = totalsOverride ?? sums;
  const scale = max || Math.max(1, ...sums);
  const index = new Map(keys.map((k, i) => [k, i]));

  const onKey = (event: KeyboardEvent<HTMLDivElement>, i: number) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onPick?.(i);
    }
  };

  return (
    // 可点选时是一组按钮（图片角色会把里面的按钮对读屏隐藏）；只读时整张图是一幅带说明的图。
    <div className={`${className ? `${className} ` : ""}${pickable ? "is-pickable" : ""}`.trim() || undefined} role={ariaLabel ? (pickable ? "group" : "img") : undefined} aria-label={ariaLabel}>
      <div className="vz-stack" style={{ height }}>
        {cols.map((col) => {
          const i = index.get(col.key);
          const live = i !== undefined;
          const segs = live ? series.map((s) => s.values[i] || 0) : col.memo?.segs ?? [];
          const total = live ? totals[i] ?? 0 : col.memo?.total ?? 0;
          const label = live ? labels[i] : col.memo?.label ?? "";
          const isPicked = live && picked.includes(i);
          const cls = [
            "vz-col",
            col.phase !== "in" ? "is-out" : "",
            live && highlight === i ? "is-on" : "",
            isPicked ? "is-picked" : "",
            live && dim.includes(i) ? "is-dim" : "",
          ].filter(Boolean).join(" ");
          const pickProps = pickable && live ? {
            role: "button" as const,
            tabIndex: 0,
            "aria-pressed": isPicked,
            "aria-label": pickLabels?.[i] ?? label,
            onClick: () => onPick?.(i),
            onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => onKey(event, i),
          } : {};
          return (
            <div key={col.key} className={cls} data-key={col.key} {...pickProps}>
              <span className="vz-total">{showTotals && total ? total : ""}</span>
              <div className="vz-bar">
                <i className="vz-empty" style={{ opacity: segs.some((v) => v > 0) ? 0 : 1 }} />
                {series.map((s, si) => (
                  <i
                    key={s.name}
                    className="vz-seg"
                    style={{ background: cssColor(s.color), height: `${((segs[si] || 0) / scale) * 100}%` }}
                    title={`${label} · ${s.name} ${segs[si] || 0}`}
                  />
                ))}
              </div>
              <span className="vz-label" style={live && showLabel && !showLabel[i] ? { visibility: "hidden" } : undefined}>{label}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function snapshotOf(data: StackSnapshot, key: string): ColMemo | undefined {
  const i = data.keys.indexOf(key);
  if (i < 0) return undefined;
  const segs = data.series.map((s) => s.values[i] || 0);
  return { label: data.labels[i] ?? "", segs, total: segs.reduce((a, b) => a + b, 0) };
}

function mergeCols(current: readonly ColState[], keys: readonly string[], before: StackSnapshot): ColState[] {
  const want = new Set(keys);
  const have = new Map(current.map((c) => [c.key, c]));
  const out: ColState[] = current.map((c) => {
    if (want.has(c.key)) return c.phase === "leave" ? { key: c.key, phase: "in" } : c;
    if (c.phase === "leave") return c;
    return { key: c.key, phase: "leave", memo: snapshotOf(before, c.key) ?? c.memo };
  });
  const isDate = (k: string) => /^\d{4}-\d{2}-\d{2}$/.test(k);
  keys.forEach((key, i) => {
    if (have.has(key)) return;
    const col: ColState = { key, phase: current.length ? "enter" : "in" };
    // 日期 key 按时间顺序插入（前后翻页时新列从对应一侧长出）；其余放在下一个已有列之前。
    let at = -1;
    if (isDate(key)) at = out.findIndex((c) => isDate(c.key) && c.key > key);
    else {
      for (let j = i + 1; j < keys.length && at < 0; j += 1) at = out.findIndex((c) => c.key === keys[j]);
    }
    if (at < 0) out.push(col);
    else out.splice(at, 0, col);
  });
  return out;
}

/* ---------- 横向条 ---------- */
export type HBarRow = { readonly label: string; readonly value: number; readonly color: string };

export function HBars({ rows, max }: { rows: readonly HBarRow[]; max?: number }) {
  const scale = max || Math.max(1, ...rows.map((r) => r.value));
  return (
    <div className="vz-hbars">
      {rows.map((row) => (
        <div className="vz-hrow" key={row.label}>
          <span className="vz-hl">{row.label}</span>
          <span className="vz-ht"><i style={{ width: `${(row.value / scale) * 100}%`, background: cssColor(row.color) }} /></span>
          <b className="vz-hv"><Roll value={row.value} /></b>
        </div>
      ))}
    </div>
  );
}

/* ---------- 迷你折线 ---------- */
export function Spark({ values, color, height = 36 }: { values: readonly number[]; color: string; height?: number }) {
  const w = 120;
  const h = height;
  const max = Math.max(1, ...values);
  const n = values.length;
  if (n < 2) return null;
  const pts = values.map((v, i): [number, number] => [(i / (n - 1)) * w, h - 3 - (v / max) * (h - 8)]);
  const line = pts.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ");
  const last = pts[pts.length - 1] ?? [w, h];
  return (
    <svg className="vz-spark" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-hidden="true">
      <polygon points={`0,${h} ${line} ${w},${h}`} style={{ fill: cssColor(`${color}-200`), opacity: 0.55 }} />
      <polyline points={line} fill="none" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" style={{ stroke: cssColor(`${color}-500`) }} />
      <circle cx={last[0]} cy={last[1]} r={2.6} style={{ fill: cssColor(`${color}-700`) }} />
    </svg>
  );
}

/* ---------- 点阵热力（类似视野计报告的点阵）：按周成列、一周 7 行 ---------- */
export type HeatCell = { readonly date: string; readonly level: number; readonly future?: boolean; readonly today?: boolean };

export function Heat({ weeks, color, rangeFrom, rangeTo, cell }: {
  weeks: readonly (readonly HeatCell[])[]; color: string; rangeFrom?: string; rangeTo?: string; cell?: string;
}) {
  const style = { gridTemplateColumns: `repeat(${weeks.length}, var(--cell, 0.8125rem))`, ...(cell ? { "--cell": cell } : {}) } as CSSProperties;
  return (
    <div className="vz-heat" style={style}>
      {weeks.flatMap((week, wi) => week.map((c, di) => {
        const inRange = !!rangeFrom && !!rangeTo && c.date >= rangeFrom && c.date <= rangeTo;
        const cls = [c.future ? "is-future" : "", c.today ? "is-today" : "", inRange ? "in-range" : ""].filter(Boolean).join(" ") || undefined;
        const bg = c.level <= 0 ? "var(--bg2)" : cssColor(`${color}-${c.level === 1 ? "200" : c.level === 2 ? "400" : "700"}`);
        return <i key={c.date} className={cls} data-date={c.date} style={{ gridColumn: wi + 1, gridRow: di + 1, background: bg }} />;
      }))}
    </div>
  );
}

/* ---------- 单日时间轴 ---------- */
export type DayEvent = {
  readonly id: string;
  readonly start: string;
  readonly end?: string;
  readonly title: string;
  readonly color: string;
  readonly done?: boolean;
  /** 截止类：画成一条带菱形的横线。 */
  readonly mark?: boolean;
  readonly sub?: string;
};

export type DayTimelineBlock = {
  readonly event: DayEvent;
  readonly start: number;
  readonly rawEnd: number;
  readonly visualEnd: number;
  readonly lane: number;
  readonly lanes: number;
};

export type DayTimelineMark = {
  readonly event: DayEvent;
  readonly start: number;
};

const DAY_EVENT_MIN_HEIGHT_PX = 38;
const DAY_EVENT_COLLISION_PX = 38;
const DAY_EPSILON = 1e-6;

function hours(t: string) {
  const [h, m] = t.split(":");
  return Number(h) + Number(m) / 60;
}

export function layoutDayTimeline(events: readonly DayEvent[], hourPx: number): {
  blocks: DayTimelineBlock[];
  marks: DayTimelineMark[];
} {
  const safeHourPx = Math.max(1, hourPx);
  const marks: DayTimelineMark[] = [];
  const timed: {
    event: DayEvent;
    index: number;
    start: number;
    rawEnd: number;
    visualEnd: number;
  }[] = [];

  events.forEach((event, index) => {
    const start = hours(event.start);
    if (event.mark) {
      marks.push({ event, start });
      return;
    }
    const rawEnd = event.end ? Math.max(start + 0.25, hours(event.end)) : start + 0.75;
    const visualEnd = Math.max(rawEnd, start + DAY_EVENT_COLLISION_PX / safeHourPx);
    timed.push({ event, index, start, rawEnd, visualEnd });
  });

  timed.sort((a, b) => a.start - b.start || a.index - b.index);

  const blocks: DayTimelineBlock[] = [];
  let cluster: typeof timed = [];
  let clusterEnd = -Infinity;

  const flushCluster = () => {
    if (!cluster.length) return;
    const laneEnds: number[] = [];
    const placed: { item: (typeof timed)[number]; lane: number }[] = [];
    for (const item of cluster) {
      let lane = laneEnds.findIndex((end) => end <= item.start + DAY_EPSILON);
      if (lane < 0) {
        lane = laneEnds.length;
        laneEnds.push(item.visualEnd);
      } else {
        laneEnds[lane] = item.visualEnd;
      }
      placed.push({ item, lane });
    }
    const lanes = laneEnds.length;
    for (const { item, lane } of placed) {
      blocks.push({
        event: item.event,
        start: item.start,
        rawEnd: item.rawEnd,
        visualEnd: item.visualEnd,
        lane,
        lanes,
      });
    }
    cluster = [];
    clusterEnd = -Infinity;
  };

  for (const item of timed) {
    if (cluster.length && item.start >= clusterEnd - DAY_EPSILON) {
      flushCluster();
    }
    cluster.push(item);
    clusterEnd = Math.max(clusterEnd, item.visualEnd);
  }
  flushCluster();

  return { blocks, marks };
}

export function DayTimeline({ from, to, hourPx = 22, now, events, ariaLabel = "今天的日程" }: {
  from: number; to: number; hourPx?: number; now?: string | null; events: readonly DayEvent[]; ariaLabel?: string;
}) {
  const ticks: number[] = [];
  for (let h = from; h <= to; h += 2) ticks.push(h);
  const { blocks } = layoutDayTimeline(events, hourPx);
  const blockByEvent = new Map(blocks.map((block) => [block.event, block]));
  const ordered = events.slice().sort((a, b) => hours(a.start) - hours(b.start));
  const totalHeight = Math.max(0, (to - from) * hourPx);
  const nowTop = now ? (Math.min(to, Math.max(from, hours(now))) - from) * hourPx : null;

  return (
    <div className="vz-day" style={{ height: totalHeight }}>
      {ticks.map((h) => (
        <span key={h} className="vz-tick" aria-hidden="true" style={{ top: (h - from) * hourPx }}>{`${h < 10 ? "0" : ""}${h}:00`}</span>
      ))}
      {/* 读屏按时间顺序读一张列表；刻度与“现在”线只是视觉参照。 */}
      <ol className="vz-day-list" aria-label={ariaLabel}>
        {ordered.map((ev) => {
          if (ev.mark) {
            const top = Math.min(totalHeight, Math.max(0, (hours(ev.start) - from) * hourPx));
            return (
              <li key={ev.id} className="vz-mark" style={{ top, "--c": cssColor(`${ev.color}-500`), "--ct": cssColor(`${ev.color}-800`) } as CSSProperties}>
                <b>{`${ev.start}  ${ev.title}`}</b>
              </li>
            );
          }
          const block = blockByEvent.get(ev);
          if (!block) return null;
          const top = Math.max(0, (block.start - from) * hourPx);
          const height = Math.max(DAY_EVENT_MIN_HEIGHT_PX, (block.rawEnd - block.start) * hourPx - 2);
          const horizontal: CSSProperties = block.lanes > 1
            ? {
                left: `calc(${(block.lane / block.lanes) * 100}% + ${block.lane > 0 ? 4 : 0}px)`,
                right: `calc(${((block.lanes - block.lane - 1) / block.lanes) * 100}% + ${block.lane < block.lanes - 1 ? 2 : 0}px)`,
              }
            : { left: 0, right: 0 };
          return (
            <li
              key={ev.id}
              className={`vz-ev${ev.done ? " is-done" : ""}`}
              style={{
                top,
                height,
                ...horizontal,
                background: cssColor(`${ev.color}-100`),
                color: cssColor(`${ev.color}-800`),
                "--c": cssColor(`${ev.color}-500`),
              } as CSSProperties}
            >
              <b>{ev.title}</b>
              {ev.sub ? <small>{ev.sub}</small> : null}
            </li>
          );
        })}
      </ol>
      {now && nowTop !== null ? (
        <div className="vz-now" aria-hidden="true" style={{ top: nowTop }}><span>{now}</span></div>
      ) : null}
    </div>
  );
}

/* ---------- 图例 ---------- */
export function Legend({ items, className }: { items: readonly { label: React.ReactNode; color: string; ring?: string }[]; className?: string }) {
  return (
    <div className={className ? `legend ${className}` : "legend"}>
      {items.map((item, i) => (
        <span key={i}>
          <i style={{ background: cssColor(item.color), ...(item.ring ? { boxShadow: `inset 0 0 0 1px ${cssColor(item.ring)}` } : {}) }} />
          {item.label}
        </span>
      ))}
    </div>
  );
}
