"use client";

import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";

import { prefersReducedMotion, slideInText, springsFor } from "./motion";

/* 玻璃胶囊：平时收成一颗胶囊（两端可带 ‹ › 前后翻段），点开后像液体一样分裂成几个选项；
   选中一个后，其余选项被吸回、再一起收成新的胶囊。色块用 SVG goo 滤镜（#cap-goo）融成一体。 */

export type CapsuleOption<V extends string> = { readonly value: V; readonly label: string; readonly sub?: string };

export type CapsuleExtra = {
  readonly key: string;
  /** 默认是下拉；date 是原生日期选择（点开系统日期面板）。 */
  readonly kind?: "select" | "date";
  /** 下拉的读屏名称，例如“上级教授”。 */
  readonly aria: string;
  /** 胶囊上显示的当前值，例如“全部教授”。 */
  readonly text: string;
  readonly value: string;
  readonly options?: readonly { readonly value: string; readonly label: string }[];
  readonly onChange: (value: string) => void;
};

export type CapsuleStep = {
  readonly prevLabel: string;
  readonly nextLabel: string;
  readonly canPrev: boolean;
  readonly canNext: boolean;
  readonly onStep: (direction: -1 | 1) => void;
};

type Props<V extends string> = {
  readonly label: string;
  readonly value: V;
  readonly options: readonly CapsuleOption<V>[];
  readonly face: { readonly title: string; readonly sub?: string };
  readonly onChange: (value: V) => void;
  /** 再点一次当前选项也触发 onChange（例如回到今天所在的那一段）。 */
  readonly always?: boolean;
  readonly step?: CapsuleStep;
  readonly extras?: readonly CapsuleExtra[];
};

const PAD = 28;
const GAP = 10;

type Rect = { x: number; y: number; w: number; h: number };

const GOO_FILTER = `<defs><filter id="cap-goo" x="-10%" y="-25%" width="120%" height="150%" color-interpolation-filters="sRGB">
<feGaussianBlur in="SourceGraphic" stdDeviation="7" result="b"></feGaussianBlur>
<feColorMatrix in="b" type="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 26 -12" result="g"></feColorMatrix>
<feGaussianBlur in="g" stdDeviation="5" result="sb"></feGaussianBlur>
<feOffset in="sb" dy="4" result="so"></feOffset>
<feFlood class="goo-shadow" result="sf"></feFlood>
<feComposite in="sf" in2="so" operator="in" result="sc"></feComposite>
<feComposite in="sc" in2="g" operator="out" result="shadow"></feComposite>
<feMorphology in="g" operator="erode" radius="1" result="e"></feMorphology>
<feComposite in="g" in2="e" operator="out" result="rim"></feComposite>
<feFlood class="goo-rim" result="rf"></feFlood>
<feComposite in="rf" in2="rim" operator="in" result="rimc"></feComposite>
<feFlood class="goo-fill" result="ff"></feFlood>
<feComposite in="ff" in2="g" operator="in" result="fill"></feComposite>
<feMerge><feMergeNode in="shadow"></feMergeNode><feMergeNode in="fill"></feMergeNode><feMergeNode in="rimc"></feMergeNode></feMerge>
</filter></defs>`;

function ensureGooFilter() {
  if (document.getElementById("cap-goo")) return;
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("width", "0");
  svg.setAttribute("height", "0");
  svg.style.position = "absolute";
  svg.innerHTML = GOO_FILTER;
  document.body.appendChild(svg);
}

function cancelAnimations(el: Element | null | undefined) {
  el?.getAnimations?.().forEach((a) => a.cancel());
}

export function Capsule<V extends string>({ label, value, options, face, onChange, always, step, extras = [] }: Props<V>) {
  const hostRef = useRef<HTMLDivElement>(null);
  const gooRef = useRef<HTMLDivElement>(null);
  const faceRef = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLButtonElement>(null);
  const titleRef = useRef<HTMLSpanElement>(null);
  const subRef = useRef<HTMLSpanElement>(null);
  const itemRefs = useRef<(HTMLElement | null)[]>([]);
  const inputRefs = useRef<(HTMLSelectElement | HTMLInputElement | null)[]>([]);
  const blobRefs = useRef<(HTMLElement | null)[]>([]);
  // gen：每次收起记一个编号；收起动画中途被重新展开时，旧的收尾回调凭编号作废。
  const state = useRef({ isOpen: false, busy: false, gen: 0 });
  const [expanded, setExpanded] = useState(false);
  const [openClass, setOpenClass] = useState(false);
  const listId = useId();
  const count = options.length + extras.length;
  const selectedIndex = Math.max(0, options.findIndex((o) => o.value === value));

  const items = () => itemRefs.current.slice(0, count).filter((el): el is HTMLElement => !!el);
  const blobs = () => blobRefs.current.slice(0, count).filter((el): el is HTMLElement => !!el);

  const faceRect = useCallback((): Rect => {
    const f = faceRef.current;
    return { x: 0, y: 0, w: f?.offsetWidth ?? 0, h: f?.offsetHeight ?? 0 };
  }, []);

  const slots = useCallback((): Rect[] => {
    const host = hostRef.current;
    const f = faceRef.current;
    if (!host || !f) return [];
    const h = f.offsetHeight;
    const hostLeft = host.getBoundingClientRect().left;
    const bound = host.closest(".dbody, .main") ?? document.documentElement;
    const br = bound.getBoundingClientRect();
    const left = Math.max(br.left, 0) + 12;
    const right = Math.min(br.right, document.documentElement.clientWidth) - 12;
    const widths = itemRefs.current.slice(0, count).map((el) => Math.ceil(el?.offsetWidth ?? 0));
    const total = widths.reduce((a, b) => a + b, 0) + GAP * (widths.length - 1);
    let x0: number;
    let limit: number;
    if (hostLeft + total <= right) { x0 = 0; limit = Infinity; }
    else if (total <= right - left) { x0 = right - total - hostLeft; limit = Infinity; }
    else { x0 = left - hostLeft; limit = right - left; }
    let x = 0;
    let y = 0;
    return widths.map((w) => {
      if (x > 0 && x + w > limit) { x = 0; y += h + GAP; }
      const r = { x: x0 + x, y, w, h };
      x += w + GAP;
      return r;
    });
  }, [count]);

  const place = (blob: HTMLElement, r: Rect) => {
    blob.style.transform = `translate(${r.x + PAD}px,${r.y + PAD}px)`;
    blob.style.width = `${r.w}px`;
    blob.style.height = `${r.h}px`;
  };

  const animateBlob = (blob: HTMLElement, to: Rect, opt: { duration: number; delay?: number; easing: string }) => {
    const from = {
      transform: blob.style.transform || `translate(${PAD}px,${PAD}px)`,
      width: blob.style.width || "0px",
      height: blob.style.height,
    };
    place(blob, to);
    if (prefersReducedMotion() || !blob.animate) return Promise.resolve();
    const a = blob.animate(
      [from, { transform: blob.style.transform, width: blob.style.width, height: blob.style.height }],
      { duration: opt.duration, delay: opt.delay ?? 0, easing: opt.easing, fill: "backwards" },
    );
    return a.finished.then(() => undefined, () => undefined);
  };

  const sizeGoo = (rects: Rect[]) => {
    const goo = gooRef.current;
    if (!goo) return;
    let w = 0;
    let h = 0;
    rects.forEach((r) => { w = Math.max(w, r.x + r.w); h = Math.max(h, r.y + r.h); });
    const minX = Math.min(0, ...rects.map((r) => r.x));
    goo.style.left = `${minX - PAD}px`;
    goo.style.width = `${w - minX + PAD * 2}px`;
    goo.style.height = `${h + PAD * 2}px`;
    // goo 容器左移后，色块坐标同步补偿。
    blobs().forEach((b) => { b.style.marginLeft = `${-minX}px`; });
  };

  const rest = useCallback((animated?: boolean) => {
    if (state.current.isOpen) return;
    const f = faceRect();
    sizeGoo([f]);
    const { liquid } = springsFor();
    blobs().forEach((b) => {
      if (animated && !prefersReducedMotion()) void animateBlob(b, f, { duration: liquid.duration, easing: liquid.easing });
      else place(b, f);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [faceRect, count]);

  const open = () => {
    const st = state.current;
    if (st.isOpen && !st.busy) return;
    if (st.busy) {
      // 正在收起时又点了胶囊：打断收起，直接重新展开，不让这一下点击落空。
      st.gen += 1;
      st.busy = false;
      blobs().forEach((b) => cancelAnimations(b));
      if (faceRef.current) cancelAnimations(faceRef.current);
    }
    st.isOpen = true;
    setExpanded(true);
    setOpenClass(true);
    const rects = slots();
    const f = faceRect();
    const { liquid } = springsFor();
    const reduce = prefersReducedMotion();
    sizeGoo([...rects, f]);
    const els = items();
    els.forEach((el, i) => {
      cancelAnimations(el);
      const r = rects[i] ?? f;
      el.style.transform = `translate(${r.x}px,${r.y}px)`;
      el.tabIndex = el.tagName === "LABEL" ? -1 : 0;
      const input = inputRefs.current[i - options.length];
      if (input) input.tabIndex = 0;
    });
    // 从胶囊中心依次“挤出”：越远的选项越晚离开，色块之间先拉出液桥再断开。
    const cx = f.w / 2;
    blobs().forEach((b, i) => {
      const r = rects[i] ?? f;
      const d = Math.abs(r.x + r.w / 2 - cx) + r.y * 2;
      place(b, f);
      void animateBlob(b, r, { duration: liquid.duration, easing: liquid.easing, delay: Math.min(220, d * 0.35) });
    });
    const faceEl = faceRef.current;
    if (faceEl) {
      if (!reduce && faceEl.animate) faceEl.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 120, fill: "forwards" });
      else faceEl.style.opacity = "0";
    }
    els.forEach((el, i) => {
      const r = rects[i] ?? f;
      const d = Math.abs(r.x + r.w / 2 - cx) + r.y * 2;
      if (reduce || !el.animate) { el.style.opacity = "1"; return; }
      el.animate(
        [{ opacity: 0, transform: `${el.style.transform} scale(.86)` }, { opacity: 1, transform: `${el.style.transform} scale(1)` }],
        { duration: 260, delay: 110 + Math.min(220, d * 0.35), easing: "cubic-bezier(.2,.8,.2,1)", fill: "both" },
      );
    });
    const target = inputRefs.current.length && selectedIndex >= options.length ? null : els[selectedIndex];
    window.setTimeout(() => {
      if (state.current.isOpen) (target ?? els[0])?.focus({ preventScroll: true });
    }, reduce ? 0 : 180);
  };

  const close = useCallback(() => {
    const st = state.current;
    if (!st.isOpen || st.busy) return;
    st.busy = true;
    const gen = ++st.gen;
    // 焦点在选项上时先回到胶囊：收起后的选项对读屏隐藏，不能留着焦点；焦点已移到别处（点在胶囊外）则不抢回。
    if (hostRef.current?.contains(document.activeElement)) mainRef.current?.focus({ preventScroll: true });
    setExpanded(false);
    const rects = slots();
    const reduce = prefersReducedMotion();
    const target = rects[selectedIndex] ?? rects[0];
    const els = itemRefs.current.slice(0, count).filter((el): el is HTMLElement => !!el);
    els.forEach((el, i) => {
      cancelAnimations(el);
      el.tabIndex = -1;
      const input = inputRefs.current[i - options.length];
      if (input) input.tabIndex = -1;
      if (reduce || !el.animate) { el.style.opacity = "0"; return; }
      el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 120, fill: "forwards" });
    });
    // 其余选项被选中项“吸”回去，再一起收成新的胶囊。
    const allBlobs = blobRefs.current.slice(0, count).filter((el): el is HTMLElement => !!el);
    const merges = allBlobs.map((b, i) => {
      const r = rects[i];
      if (i === selectedIndex || !target || !r) return Promise.resolve();
      const d = Math.abs(r.x + r.w / 2 - (target.x + target.w / 2)) + Math.abs(r.y - target.y) * 2;
      return animateBlob(b, target, { duration: 300, delay: Math.max(0, 140 - d * 0.25), easing: "cubic-bezier(.55, 0, .75, .25)" });
    });
    void Promise.all(merges).then(() => {
      if (st.gen !== gen) return;
      st.isOpen = false;
      setOpenClass(false);
      const { liquid } = springsFor();
      const f = faceRect();
      const all = allBlobs.map((b) => animateBlob(b, f, { duration: liquid.duration, easing: liquid.easing }));
      const faceEl = faceRef.current;
      if (faceEl) {
        cancelAnimations(faceEl);
        faceEl.style.opacity = "";
        if (!reduce && faceEl.animate) faceEl.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, delay: 120, fill: "backwards" });
      }
      void Promise.all(all).then(() => {
        if (st.gen !== gen) return;
        st.busy = false;
        sizeGoo([faceRect()]);
        rest();
      });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [count, faceRect, options.length, rest, selectedIndex, slots]);

  const choose = (next: V) => {
    if (next !== value || always) onChange(next);
    close();
  };

  const relayout = () => {
    if (!state.current.isOpen) { rest(true); return; }
    const rects = slots();
    const f = faceRect();
    const { snappy } = springsFor();
    sizeGoo([...rects, f]);
    items().forEach((el, i) => {
      const r = rects[i] ?? f;
      el.getAnimations?.().forEach((a) => a.finish());
      el.style.transform = `translate(${r.x}px,${r.y}px)`;
      el.style.opacity = "1";
      const b = blobRefs.current[i];
      if (b) void animateBlob(b, r, { duration: snappy.duration, easing: snappy.easing });
    });
  };

  // 首次排版：等字体就绪再量一次；窗口变化时跟着重排。
  useLayoutEffect(() => {
    ensureGooFilter();
    rest();
    let alive = true;
    void document.fonts?.ready.then(() => { if (alive) rest(); });
    const raf = requestAnimationFrame(() => rest());
    return () => { alive = false; cancelAnimationFrame(raf); };
  }, [rest]);

  useEffect(() => {
    const onResize = () => (state.current.isOpen ? undefined : rest());
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [rest]);

  // 胶囊上的文字换了：新文字自下而上滑入，胶囊宽度平滑过渡到新宽度。
  const firstFace = useRef(true);
  useLayoutEffect(() => {
    if (firstFace.current) { firstFace.current = false; return; }
    slideInText(titleRef.current);
    if (face.sub) slideInText(subRef.current);
    if (!state.current.isOpen) rest(true);
  }, [face.title, face.sub, rest]);

  // 点在胶囊外面：收起。
  useEffect(() => {
    if (!expanded) return;
    const outside = (event: PointerEvent) => {
      if (hostRef.current && !hostRef.current.contains(event.target as Node)) close();
    };
    document.addEventListener("pointerdown", outside, true);
    return () => document.removeEventListener("pointerdown", outside, true);
  }, [expanded, close]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!state.current.isOpen) return;
    const els = items().map((el, i) => (i >= options.length ? inputRefs.current[i - options.length] ?? el : el));
    const i = els.indexOf(document.activeElement as HTMLElement);
    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(); }
    else if (event.key === "ArrowRight" || event.key === "ArrowDown") { event.preventDefault(); els[(i + 1) % els.length]?.focus(); }
    else if (event.key === "ArrowLeft" || event.key === "ArrowUp") { event.preventDefault(); els[(i - 1 + els.length) % els.length]?.focus(); }
  };

  const stepBy = (direction: -1 | 1) => {
    if (state.current.isOpen) close();
    step?.onStep(direction);
  };

  const mainLabel = `${label}：${face.title}${face.sub ? ` ${face.sub}` : ""}`;

  return (
    <div ref={hostRef} className={`cap-host cap${openClass ? " is-open" : ""}`} role="group" aria-label={label} onKeyDown={onKeyDown}>
      <div ref={gooRef} className="cap-goo" aria-hidden="true">
        {Array.from({ length: count }, (_, i) => (
          <i key={i} className="cap-blob" ref={(el) => { blobRefs.current[i] = el; }} />
        ))}
      </div>
      <div ref={faceRef} className="cap-face">
        {step ? (
          <button type="button" className="cap-arr" aria-label={step.prevLabel} disabled={!step.canPrev} onClick={() => stepBy(-1)}>
            <ChevronLeft className="i" aria-hidden="true" />
          </button>
        ) : null}
        <button
          ref={mainRef}
          type="button"
          className="cap-main"
          aria-haspopup="listbox"
          aria-expanded={expanded}
          aria-controls={listId}
          aria-label={mainLabel}
          onClick={() => (state.current.isOpen && !state.current.busy ? close() : open())}
        >
          <span className="cap-t" ref={titleRef}>{face.title}</span>
          <span className="cap-s" ref={subRef} hidden={!face.sub}>{face.sub ?? ""}</span>
          <ChevronDown className="i" aria-hidden="true" />
        </button>
        {step ? (
          <button type="button" className="cap-arr" aria-label={step.nextLabel} disabled={!step.canNext} onClick={() => stepBy(1)}>
            <ChevronRight className="i" aria-hidden="true" />
          </button>
        ) : null}
      </div>
      <div className="cap-opts" role="listbox" id={listId} aria-label={label} aria-hidden={expanded ? undefined : true}>
        {options.map((option, i) => (
          <button
            key={option.value}
            ref={(el) => { itemRefs.current[i] = el; }}
            type="button"
            className="cap-opt"
            role="option"
            aria-selected={option.value === value}
            aria-label={option.sub ? `${option.label} ${option.sub}` : undefined}
            tabIndex={-1}
            onClick={() => choose(option.value)}
          >
            <b>{option.label}</b>
            {option.sub ? <small>{option.sub}</small> : null}
          </button>
        ))}
        {extras.map((extra, j) => (
          <label key={extra.key} className="cap-opt cap-x" ref={(el) => { itemRefs.current[options.length + j] = el; }}>
            <span className="cap-xl">{extra.text}</span>
            <ChevronDown className="i" aria-hidden="true" />
            {extra.kind === "date" ? (
              <input
                ref={(el) => { inputRefs.current[j] = el; }}
                type="date"
                min="0001-01-01"
                max="9999-12-31"
                aria-label={extra.aria}
                tabIndex={-1}
                value={extra.value}
                onClick={(event) => { try { event.currentTarget.showPicker(); } catch { /* 旧浏览器没有 showPicker */ } }}
                onChange={(event) => {
                  extra.onChange(event.target.value);
                  window.requestAnimationFrame(() => relayout());
                }}
              />
            ) : (
              <select
                ref={(el) => { inputRefs.current[j] = el; }}
                aria-label={extra.aria}
                tabIndex={-1}
                value={extra.value}
                onChange={(event) => {
                  extra.onChange(event.target.value);
                  window.requestAnimationFrame(() => relayout());
                }}
              >
                {(extra.options ?? []).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            )}
          </label>
        ))}
      </div>
    </div>
  );
}
