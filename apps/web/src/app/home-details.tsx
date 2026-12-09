"use client";

import { ArrowUpRight, ChevronLeft, X } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type MouseEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { useShell } from "@/components/app-shell";
import { CaseReader } from "@/components/case-reader";
import { DailyLearningDetail } from "@/components/daily-learning-detail";
import { useDailyLearning } from "@/components/daily-learning-provider";
import { KnowledgeLibrary } from "@/components/knowledge-library";
import { PersonalEntryDetail } from "@/components/personal-entry-detail";
import { phase, prefersReducedMotion, springsFor, tween } from "@/components/spectrum/motion";
import { getLocalIsoDate } from "@/lib/format";
import { useWorkbenchDate } from "@/lib/use-workbench-date";

import { CalendarView } from "./calendar/calendar-view";
import { ProjectsView } from "./projects/projects-view";
import { TodoView } from "./todo-list/todo-view";
import { WardView } from "./ward/ward-view";

/* 首页：点击模块原位放大为详情视图（即对应页面的完整内容），其余模块缩成底部玻璃缩略图；
   点缩略图切换主视图（当前视图缩回自己的缩略图位置），关闭时所有模块沿原路飞回网格。
   卡片的“脸”、缩略图与飞行中的卡片都是静态 DOM 副本；详情里的内容是真正的页面组件，数据实时同步。 */

type DetailKey = "case" | "learn" | "cal" | "proj" | "todo" | "ward";
type Sub = { kind: "case" | "lesson"; id: string; personal: boolean };
type Rect = { x: number; y: number; w: number; h: number };
type PanelEntry = { id: number; key: DetailKey };
type Clone = { node: HTMLElement; w: number; h: number; k?: number };

const detailHref: Record<DetailKey, string> = { case: "/cases", learn: "/learn", cal: "/calendar", proj: "/projects", todo: "/todo-list", ward: "/ward" };
const pathToKey: Record<string, DetailKey> = { "/cases": "case", "/learn": "learn", "/calendar": "cal", "/projects": "proj", "/todo-list": "todo", "/ward": "ward" };

const subscribeNothing = () => () => {};

function rectOf(node: Element): Rect {
  const r = node.getBoundingClientRect();
  return { x: r.left, y: r.top, w: r.width, h: r.height };
}
const lerp = (a: number, b: number, p: number) => a + (b - a) * p;
const lerpRect = (a: Rect, b: Rect, p: number): Rect => ({ x: lerp(a.x, b.x, p), y: lerp(a.y, b.y, p), w: Math.max(1, lerp(a.w, b.w, p)), h: Math.max(1, lerp(a.h, b.h, p)) });
function setRect(node: HTMLElement, r: Rect) {
  node.style.left = `${r.x}px`;
  node.style.top = `${r.y}px`;
  node.style.width = `${r.w}px`;
  node.style.height = `${r.h}px`;
}
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, prefersReducedMotion() ? 0 : ms));
const finished = (a?: Animation | null) => (a ? a.finished.then(() => undefined, () => undefined) : Promise.resolve());

function cloneCard(card: HTMLElement): Clone {
  const w = card.offsetWidth;
  const h = card.offsetHeight;
  const node = card.cloneNode(true) as HTMLElement;
  [node, ...Array.from(node.querySelectorAll("[id], [aria-labelledby], [for], [aria-controls], [aria-describedby]"))].forEach((n) => {
    ["id", "aria-labelledby", "for", "aria-controls", "aria-describedby"].forEach((attr) => n.removeAttribute(attr));
  });
  node.setAttribute("aria-hidden", "true");
  node.inert = true;
  node.classList.add("is-clone");
  node.removeAttribute("data-detail");
  node.style.width = `${w}px`;
  node.style.height = `${h}px`;
  return { node, w, h };
}

function applyInert(el: HTMLElement | null | undefined, inert: boolean) {
  if (!el) return;
  el.inert = inert;
  el.toggleAttribute("inert", inert);
}

function DetailView({ k, showLearnLibrary = false }: { k: DetailKey; showLearnLibrary?: boolean }) {
  const daily = useDailyLearning();
  const today = useWorkbenchDate() ?? getLocalIsoDate();
  if (k === "case") return <KnowledgeLibrary kind="case" />;
  if (k === "learn") {
    const lesson = showLearnLibrary
      ? undefined
      : daily.entries.filter((entry) => entry.kind === "lesson" && entry.date <= today).sort((a, b) => b.date.localeCompare(a.date))[0];
    return lesson ? <DailyLearningDetail kind="lesson" contentId={lesson.id} /> : <KnowledgeLibrary kind="lesson" />;
  }
  if (k === "cal") return <CalendarView />;
  if (k === "proj") return <ProjectsView />;
  if (k === "todo") return <TodoView />;
  return <WardView />;
}

/** 首页模块玻璃（试验）：每个模块背后一圈模块色的柔光，一次性画进低分辨率 canvas，只在布局或配色变化时重画。 */
function HomeAura({ gridRef }: { gridRef: React.RefObject<HTMLDivElement | null> }) {
  const layerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const layer = layerRef.current;
    const canvas = canvasRef.current;
    const grid = gridRef.current;
    const main = layer?.parentElement;
    if (!layer || !canvas || !grid || !main) return;
    const root = document.documentElement;
    const probes = new Map<string, HTMLElement>();
    const colorOf = (card: Element) => {
      const moduleClass = (card.className.match(/\bm-[a-z]+\b/) ?? ["m-set"])[0];
      let probe = probes.get(moduleClass);
      if (!probe) { probe = document.createElement("i"); probe.className = moduleClass; layer.appendChild(probe); probes.set(moduleClass, probe); }
      return getComputedStyle(probe).getPropertyValue("--m400").trim() || "#9aa3b2";
    };
    const K = 0.25;
    let raf = 0;
    const draw = () => {
      raf = 0;
      if (!root.classList.contains("mod-glass")) return;
      const W = main.clientWidth;
      const H = main.clientHeight;
      if (!W || !H) return;
      const cw = Math.ceil(W * K);
      const ch = Math.ceil(H * K);
      if (canvas.width !== cw) canvas.width = cw;
      if (canvas.height !== ch) canvas.height = ch;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      const base = main.getBoundingClientRect();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, cw, ch);
      ctx.setTransform(K, 0, 0, K, 0, 0);
      // 模糊交给 CSS filter: blur(13px)（Safari 对 Canvas ctx.filter 长期不生效，CSS 滤镜在各浏览器一致走 GPU）。
      ctx.lineWidth = 12;
      grid.querySelectorAll(":scope > .w").forEach((card) => {
        const r = card.getBoundingClientRect();
        ctx.globalAlpha = 0.5;
        ctx.strokeStyle = colorOf(card);
        ctx.beginPath();
        if (typeof ctx.roundRect === "function") ctx.roundRect(r.left - base.left, r.top - base.top, r.width, r.height, 22);
        else ctx.rect(r.left - base.left, r.top - base.top, r.width, r.height);
        ctx.stroke();
      });
    };
    const schedule = () => { if (!raf) raf = requestAnimationFrame(draw); };
    schedule();
    const ro = typeof ResizeObserver === "function" ? new ResizeObserver(schedule) : null;
    ro?.observe(grid);
    grid.querySelectorAll(":scope > .w").forEach((card) => ro?.observe(card));
    // 换配色（颜色变了）或重新打开玻璃时重画
    const mo = typeof MutationObserver === "function" ? new MutationObserver(schedule) : null;
    mo?.observe(root, { attributes: true, attributeFilter: ["data-palette", "class"] });
    window.addEventListener("resize", schedule);
    void document.fonts?.ready.then(schedule);
    return () => {
      cancelAnimationFrame(raf);
      ro?.disconnect();
      mo?.disconnect();
      window.removeEventListener("resize", schedule);
      probes.forEach((probe) => probe.remove());
    };
  }, [gridRef]);
  return <div ref={layerRef} className="home-aura" aria-hidden="true"><canvas ref={canvasRef} /></div>;
}

type Pending =
  | { type: "open"; key: DetailKey; rects: Record<string, Rect> }
  | { type: "switch"; from: PanelEntry; to: PanelEntry; fromMini: Rect; landing: Rect };

export function HomeDetails({ children }: { children: ReactNode }) {
  const { setDockAway } = useShell();
  const hostRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const scrimRef = useRef<HTMLDivElement>(null);
  const slotRefs = useRef(new Map<DetailKey, { btn: HTMLButtonElement | null; box: HTMLSpanElement | null }>());
  const minis = useRef(new Map<DetailKey, Clone>());
  const panelNodes = useRef(new Map<number, { node: HTMLElement | null; faceHost: HTMLElement | null; body: HTMLElement | null; bar: HTMLElement | null; face?: Clone }>());
  const [order, setOrder] = useState<{ key: DetailKey; label: string }[]>([]);
  const [panels, setPanels] = useState<PanelEntry[]>([]);
  const [subs, setSubs] = useState<Record<number, Sub | null>>({});
  const [learnLibrary, setLearnLibrary] = useState<Record<number, boolean>>({});
  // 只在浏览器里渲染浮层（服务端没有 document.body）。
  const mounted = useSyncExternalStore(subscribeNothing, () => true, () => false);
  const busy = useRef(false);
  const closing = useRef(false);
  const queuedClose = useRef(false);
  const current = useRef<{ entry: PanelEntry; R: Rect } | null>(null);
  const pending = useRef<Pending | null>(null);
  const seq = useRef(0);
  const inertTargets = useRef<HTMLElement[]>([]);

  const setBackgroundInert = useCallback((inert: boolean) => {
    if (inert) {
      const targets = [
        document.getElementById("main-content"),
        document.querySelector<HTMLElement>("header.mbar"),
      ].filter((el): el is HTMLElement => Boolean(el));
      inertTargets.current = targets;
      targets.forEach((el) => applyInert(el, true));
      return;
    }
    const targets = new Set<HTMLElement>(inertTargets.current);
    const main = document.getElementById("main-content");
    const mbar = document.querySelector<HTMLElement>("header.mbar");
    if (main) targets.add(main);
    if (mbar) targets.add(mbar);
    targets.forEach((el) => applyInert(el, false));
    inertTargets.current = [];
  }, []);

  const cards = useCallback(() => Array.from(gridRef.current?.querySelectorAll<HTMLElement>(":scope > [data-detail]") ?? []), []);
  const cardOf = useCallback((key: DetailKey) => gridRef.current?.querySelector<HTMLElement>(`:scope > [data-detail="${key}"]`) ?? null, []);

  const detailRect = useCallback((): Rect => {
    const root = document.documentElement;
    const vw = root.clientWidth;
    const vh = window.innerHeight;
    const mobile = vw <= 840;
    const side = mobile ? 8 : 20;
    const top = mobile ? 8 : 16;
    const strip = stripRef.current;
    const stripH = strip?.offsetHeight || (mobile ? 92 : 148);
    const parsedBottom = strip ? Number.parseFloat(getComputedStyle(strip).bottom || "0") : 0;
    const stripBottom = Number.isFinite(parsedBottom) && parsedBottom > 0 ? parsedBottom : (mobile ? 10 : 14);
    const bottom = vh - (stripH + stripBottom) - (mobile ? 8 : 14);
    return { x: side, y: top, w: vw - side * 2, h: Math.max(220, bottom - top) };
  }, []);

  /* 缩略图按模块原比例等高显示：框与缩略图完全重合，没有留白。 */
  const buildMinis = useCallback(() => {
    const H = document.documentElement.clientWidth <= 840 ? 60 : 92;
    cards().forEach((card) => {
      const key = card.dataset.detail as DetailKey;
      const slot = slotRefs.current.get(key);
      if (!slot?.box || !slot.btn) return;
      minis.current.get(key)?.node.remove();
      const mini = cloneCard(card);
      mini.node.classList.add("slot-mini");
      slot.box.appendChild(mini.node);
      minis.current.set(key, mini);
      const w = Math.round(Math.min(H * 3, (H * mini.w) / mini.h));
      slot.btn.style.setProperty("--w", `${w}px`);
      slot.btn.style.setProperty("--h", `${H}px`);
    });
  }, [cards]);

  const placeMini = useCallback((key: DetailKey) => {
    const slot = slotRefs.current.get(key);
    const mini = minis.current.get(key);
    if (!slot?.box || !mini) return;
    const bw = slot.box.clientWidth;
    const bh = slot.box.clientHeight;
    if (!bw || !bh) return;
    const k = Math.max(bw / mini.w, bh / mini.h);
    mini.k = k;
    mini.node.style.left = `${(bw - mini.w * k) / 2}px`;
    mini.node.style.top = "0px";
    mini.node.style.transform = `scale(${k})`;
  }, []);

  const placeAll = useCallback(() => order.forEach(({ key }) => placeMini(key)), [order, placeMini]);

  /* 详情里改了数据后，缩略图和飞回去的“脸”都要换成卡片的最新样子。 */
  const refreshMini = useCallback((key: DetailKey) => {
    const card = cardOf(key);
    const old = minis.current.get(key);
    const slot = slotRefs.current.get(key);
    if (!card || !old || !slot?.box) return;
    const visibility = old.node.style.visibility;
    const mini = cloneCard(card);
    mini.node.classList.add("slot-mini");
    mini.node.style.visibility = visibility;
    slot.box.replaceChild(mini.node, old.node);
    minis.current.set(key, mini);
    placeMini(key);
  }, [cardOf, placeMini]);

  const refreshFace = useCallback((entry: PanelEntry) => {
    const nodes = panelNodes.current.get(entry.id);
    const card = cardOf(entry.key);
    if (!nodes?.faceHost || !card) return;
    const face = cloneCard(card);
    face.node.classList.add("dface");
    if (nodes.face) {
      face.node.style.transform = nodes.face.node.style.transform;
      face.node.style.opacity = nodes.face.node.style.opacity;
      nodes.face.node.remove();
    }
    nodes.faceHost.appendChild(face.node);
    nodes.face = face;
  }, [cardOf]);

  const miniRect = useCallback((key: DetailKey): Rect => {
    const slot = slotRefs.current.get(key);
    const mini = minis.current.get(key);
    if (!slot?.box || !mini) return { x: 0, y: 0, w: 1, h: 1 };
    const b = rectOf(slot.box);
    const k = mini.k ?? 0.2;
    return { x: b.x + (b.w - mini.w * k) / 2, y: b.y, w: mini.w * k, h: mini.h * k };
  }, []);

  /* 当前模块的缩略图收起（宽度 0）：同时对读屏和键盘隐藏，缩略条里只剩可以切换过去的模块。 */
  const setActive = useCallback((key: DetailKey) => {
    slotRefs.current.forEach((slot, k) => {
      const active = k === key;
      slot.btn?.classList.toggle("is-active", active);
      if (!slot.btn) return;
      slot.btn.tabIndex = active ? -1 : 0;
      slot.btn.inert = active;
      if (active) slot.btn.setAttribute("aria-hidden", "true");
      else slot.btn.removeAttribute("aria-hidden");
    });
  }, []);

  /* 面板飞行：逐帧插值位置与尺寸；内容固定为最终尺寸只做裁切，不随动画重排。 */
  const flyPanel = useCallback((entry: PanelEntry, from: Rect, to: Rect, mode: "open" | "close", duration?: number) => {
    const nodes = panelNodes.current.get(entry.id);
    const { panel: spring } = springsFor();
    return new Promise<void>((resolve) => {
      if (!nodes?.node || !nodes.face || !nodes.body || !nodes.bar) { resolve(); return; }
      const { node, face, body, bar } = nodes;
      tween({
        duration: duration ?? spring.duration,
        ease: spring.fn,
        update: (e, t) => {
          // 折叠或旋转屏幕时，展开中的面板继续飞向新的可用区域。
          const target = mode === "open" && current.current?.entry.id === entry.id ? current.current.R : to;
          const r = lerpRect(from, target, e);
          setRect(node, r);
          const k = Math.min(1, r.w / face.w);
          face.node.style.transform = `scale(${k})`;
          node.style.borderRadius = `${Math.max(8, Math.min(22, 22 * k * 1.4))}px`;
          if (mode === "open") {
            face.node.style.opacity = String(1 - phase(t, 0.08, 0.5));
            body.style.opacity = String(phase(t, 0.3, 0.85));
            bar.style.opacity = String(phase(t, 0.55, 1));
          } else {
            body.style.opacity = String(1 - phase(t, 0, 0.3));
            bar.style.opacity = String(1 - phase(t, 0, 0.2));
            face.node.style.opacity = String(phase(t, 0.08, 0.45));
          }
        },
        done: resolve,
      });
    });
  }, []);

  const finishOpening = useCallback((entry: PanelEntry) => {
    const cur = current.current;
    const node = panelNodes.current.get(entry.id)?.node;
    if (!node || cur?.entry.id !== entry.id) return;
    // 其他卡片的动画有可能在面板之后结束，这期间视口仍可能变化。
    setRect(node, cur.R);
    const focused = document.activeElement;
    if (!node.contains(focused) && !focused?.closest('[role="dialog"][aria-modal="true"], dialog[open]')) {
      node.focus({ preventScroll: true });
    }
  }, []);

  /* 其他模块：整张卡片的副本做 transform 飞行（只动 transform，开销小）。 */
  const flyCard = useCallback((key: DetailKey, from: Rect, to: Rect, delay: number) => {
    const card = cardOf(key);
    if (!card) return Promise.resolve<HTMLElement | null>(null);
    const c = cloneCard(card);
    c.node.classList.add("flyer");
    const T = (r: Rect) => `translate(${r.x}px,${r.y}px) scale(${r.w / c.w})`;
    c.node.style.transform = T(to);
    document.body.appendChild(c.node);
    if (prefersReducedMotion() || !c.node.animate) return Promise.resolve<HTMLElement | null>(c.node);
    const { soft } = springsFor();
    const a = c.node.animate([{ transform: T(from) }, { transform: T(to) }], { duration: soft.duration, delay, easing: soft.easing, fill: "backwards" });
    return finished(a).then(() => c.node as HTMLElement | null);
  }, [cardOf]);

  const open = useCallback((key: DetailKey) => {
    if (busy.current || current.current) return;
    busy.current = true;
    closing.current = false;
    queuedClose.current = false;
    const rects: Record<string, Rect> = {};
    const list = cards();
    list.forEach((card) => { rects[card.dataset.detail!] = rectOf(card); });
    const root = document.documentElement;
    const gutter = window.innerWidth - root.clientWidth;
    root.classList.add("is-detail");
    if (gutter > 0) root.style.paddingRight = `${gutter}px`;
    seq.current += 1;
    const entry = { id: seq.current, key };
    pending.current = { type: "open", key, rects };
    setOrder(list.map((card) => ({ key: card.dataset.detail as DetailKey, label: card.dataset.label ?? card.dataset.detail! })));
    setPanels([entry]);
    setSubs({});
    setLearnLibrary({});
  }, [cards]);

  const closeSub = useCallback((entry: PanelEntry | undefined, instant = false) => {
    if (!entry) return;
    const nodes = panelNodes.current.get(entry.id);
    const subNode = nodes?.node?.querySelector<HTMLElement>(":scope > .dsub");
    const bodyNode = nodes?.body;
    bodyNode?.getAnimations?.().forEach((a) => a.cancel());
    if (!subNode || instant || prefersReducedMotion() || !subNode.animate) {
      setSubs((current) => ({ ...current, [entry.id]: null }));
      return;
    }
    const { panel } = springsFor();
    bodyNode?.animate([{ transform: "translateX(-18%)", opacity: 0.4 }, { transform: "translateX(0)", opacity: 1 }], { duration: panel.duration, easing: panel.easing });
    subNode.animate([{ transform: "translateX(0)" }, { transform: "translateX(100%)" }], { duration: 320, easing: "cubic-bezier(.4,0,.2,1)", fill: "forwards" })
      .onfinish = () => setSubs((current) => ({ ...current, [entry.id]: null }));
  }, []);

  const switchTo = useCallback((key: DetailKey) => {
    const cur = current.current;
    if (busy.current || !cur || key === cur.entry.key) return;
    closeSub(cur.entry, true);
    busy.current = true;
    order.forEach(({ key: k }) => refreshMini(k));
    refreshFace(cur.entry);
    const fromMini = miniRect(key);
    // 先量出切换后的缩略图位置，再恢复原状让 CSS 过渡跑起来。
    const strip = stripRef.current;
    strip?.classList.add("no-anim");
    setActive(key);
    placeAll();
    const landing = miniRect(cur.entry.key);
    setActive(cur.entry.key);
    void strip?.offsetWidth;
    strip?.classList.remove("no-anim");
    setActive(key);
    const oldMini = minis.current.get(cur.entry.key);
    const newMini = minis.current.get(key);
    if (oldMini) oldMini.node.style.visibility = "hidden";
    if (newMini) newMini.node.style.visibility = "hidden";
    seq.current += 1;
    const to = { id: seq.current, key };
    pending.current = { type: "switch", from: cur.entry, to, fromMini, landing };
    setPanels((list) => [...list, to]);
  }, [closeSub, miniRect, order, placeAll, refreshFace, refreshMini, setActive]);

  const close = useCallback(() => {
    const cur = current.current;
    if (busy.current || !cur) return;
    closeSub(cur.entry, true);
    busy.current = true;
    closing.current = true;
    queuedClose.current = false;
    refreshFace(cur.entry);
    const rects: Record<string, Rect> = {};
    cards().forEach((card) => { rects[card.dataset.detail!] = rectOf(card); });
    const target = rects[cur.entry.key]!;
    const back = flyPanel(cur.entry, cur.R, target, "close");
    const cx = target.x + target.w / 2;
    const cy = target.y + target.h / 2;
    const flyers = order.filter(({ key }) => key !== cur.entry.key).map(({ key }) => {
      const from = miniRect(key);
      const r = rects[key]!;
      const d = Math.hypot(r.x + r.w / 2 - cx, r.y + r.h / 2 - cy);
      const mini = minis.current.get(key);
      if (mini) mini.node.style.visibility = "hidden";
      return flyCard(key, from, r, Math.max(0, 120 - d * 0.08));
    });
    if (!prefersReducedMotion()) {
      stripRef.current?.animate?.([{ opacity: 1, transform: "translate(-50%, 0)" }, { opacity: 0, transform: "translate(-50%, 28px)" }], { duration: 260, easing: "ease-in", fill: "forwards" });
      scrimRef.current?.animate?.([{ opacity: 1 }, { opacity: 0 }], { duration: 360, delay: 120, fill: "forwards" });
    }
    window.setTimeout(() => setDockAway(false), prefersReducedMotion() ? 0 : 220);
    void Promise.all([...flyers, back.then(() => null)]).then((nodes) => {
      document.getElementById("main-content")?.classList.remove("is-away");
      setBackgroundInert(false);
      nodes.forEach((n) => n?.remove());
      const root = document.documentElement;
      root.classList.remove("is-detail");
      root.style.paddingRight = "";
      minis.current.forEach((mini) => mini.node.remove());
      minis.current.clear();
      current.current = null;
      busy.current = false;
      closing.current = false;
      setPanels([]);
      setOrder([]);
      setSubs({});
      setLearnLibrary({});
      cardOf(cur.entry.key)?.querySelector<HTMLElement>("[data-expand]")?.focus({ preventScroll: true });
    });
  }, [cardOf, cards, closeSub, flyCard, flyPanel, miniRect, order, refreshFace, setBackgroundInert, setDockAway]);

  /* 打开、切换：等 React 把面板与缩略图条渲染出来，再量尺寸、跑动画。 */
  useLayoutEffect(() => {
    const op = pending.current;
    if (!op) return;
    pending.current = null;
    if (op.type === "open") {
      const entry = panels[0];
      if (!entry) return;
      buildMinis();
      setActive(op.key);
      const strip = stripRef.current;
      strip?.classList.add("no-anim");
      order.forEach(({ key }) => placeMini(key));
      const targets: Record<string, Rect> = {};
      order.forEach(({ key }) => {
        if (key !== op.key) targets[key] = miniRect(key);
        const mini = minis.current.get(key);
        if (mini) mini.node.style.visibility = "hidden";
      });
      void strip?.offsetWidth;
      strip?.classList.remove("no-anim");
      const R = detailRect();
      refreshFace(entry);
      const nodes = panelNodes.current.get(entry.id);
      if (nodes?.node && nodes.body && nodes.bar) {
        setRect(nodes.node, op.rects[op.key]!);
        nodes.body.style.width = `${R.w}px`;
        nodes.body.style.height = `${R.h}px`;
        nodes.body.style.opacity = "0";
        nodes.bar.style.opacity = "0";
      }
      document.getElementById("main-content")?.classList.add("is-away");
      setDockAway(true);
      if (!prefersReducedMotion()) {
        strip?.animate?.([{ opacity: 0, transform: "translate(-50%, 28px)" }, { opacity: 1, transform: "translate(-50%, 0)" }], { duration: 420, delay: 80, easing: "cubic-bezier(.2,.8,.2,1)", fill: "backwards" });
        scrimRef.current?.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: 300, fill: "backwards" });
      }
      const origin = op.rects[op.key]!;
      const cx = origin.x + origin.w / 2;
      const cy = origin.y + origin.h / 2;
      const flights = order.filter(({ key }) => key !== op.key).map(({ key }) => {
        const r = op.rects[key]!;
        const d = Math.hypot(r.x + r.w / 2 - cx, r.y + r.h / 2 - cy);
        return flyCard(key, r, targets[key]!, Math.min(140, d * 0.08)).then((node) => {
          const mini = minis.current.get(key);
          if (mini) mini.node.style.visibility = "";
          node?.remove();
        });
      });
      current.current = { entry, R };
      void Promise.all([...flights, flyPanel(entry, origin, R, "open")]).then(() => {
        busy.current = false;
        if (queuedClose.current) {
          queuedClose.current = false;
          close();
          return;
        }
        finishOpening(entry);
      });
      return;
    }
    // switch
    const R = current.current?.R ?? detailRect();
    refreshFace(op.to);
    const nodes = panelNodes.current.get(op.to.id);
    const oldNodes = panelNodes.current.get(op.from.id);
    if (nodes?.node && nodes.body && nodes.bar && nodes.face) {
      setRect(nodes.node, op.fromMini);
      nodes.face.node.style.transform = `scale(${op.fromMini.w / nodes.face.w})`;
      nodes.body.style.width = `${R.w}px`;
      nodes.body.style.height = `${R.h}px`;
      nodes.body.style.opacity = "0";
      nodes.bar.style.opacity = "0";
      nodes.node.style.zIndex = "72";
    }
    if (oldNodes?.node) oldNodes.node.style.zIndex = "73";
    const { panel } = springsFor();
    const back = flyPanel(op.from, R, op.landing, "close", Math.round(panel.duration * 0.8)).then(() => {
      const mini = minis.current.get(op.from.key);
      if (mini) mini.node.style.visibility = "";
      setPanels((list) => list.filter((p) => p.id !== op.from.id));
      setLearnLibrary((current) => {
        if (!current[op.from.id]) return current;
        const next = { ...current };
        delete next[op.from.id];
        return next;
      });
    });
    const forth = wait(70).then(() => flyPanel(op.to, op.fromMini, R, "open"));
    current.current = { entry: op.to, R };
    void Promise.all([back, forth]).then(() => {
      busy.current = false;
      const node = panelNodes.current.get(op.to.id)?.node;
      if (node) node.style.zIndex = "";
      if (queuedClose.current) {
        queuedClose.current = false;
        close();
        return;
      }
      finishOpening(op.to);
    });
  }, [buildMinis, close, detailRect, finishOpening, flyCard, flyPanel, miniRect, order, panels, placeMini, refreshFace, setActive, setDockAway]);

  const isOpen = panels.length > 0;
  useEffect(() => {
    if (!isOpen) return;
    setBackgroundInert(true);
    return () => setBackgroundInert(false);
  }, [isOpen, setBackgroundInert]);

  // 离开首页（点了详情里的其他链接）时收拾干净。
  useEffect(() => () => {
    const root = document.documentElement;
    root.classList.remove("is-detail");
    root.style.paddingRight = "";
    document.getElementById("main-content")?.classList.remove("is-away");
    setBackgroundInert(false);
    document.querySelectorAll("body > .flyer").forEach((node) => node.remove());
    setDockAway(false);
  }, [setBackgroundInert, setDockAway]);

  useEffect(() => {
    if (!panels.length) return;
    const onKey = (event: KeyboardEvent) => {
      // 胶囊、弹窗、看图器先处理 Esc
      if (event.key !== "Escape" || event.defaultPrevented || !current.current) return;
      if (document.querySelector('.cap.is-open, [role="dialog"][aria-modal="true"], dialog[open]')) return;
      event.preventDefault();
      if (busy.current) {
        if (!closing.current) queuedClose.current = true;
        return;
      }
      const entry = current.current.entry;
      if (subs[entry.id]) closeSub(entry);
      else close();
    };
    const onResize = () => {
      const cur = current.current;
      if (!cur || closing.current) return;
      const R = detailRect();
      cur.R = R;
      const nodes = panelNodes.current.get(cur.entry.id);
      if (nodes?.node && nodes.body) {
        if (!busy.current) setRect(nodes.node, R);
        nodes.body.style.width = `${R.w}px`;
        nodes.body.style.height = `${R.h}px`;
      }
      placeAll();
    };
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", onResize);
    return () => {
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onResize);
    };
  }, [close, closeSub, detailRect, panels.length, placeAll, subs]);

  /* 点模块（不是点里面的链接、按钮、输入框）就展开；右上角 ⤢ 也展开。 */
  function onGridClick(event: MouseEvent<HTMLDivElement>) {
    const target = event.target as HTMLElement;
    if (target.closest('[role="dialog"], .dialog-backdrop, dialog')) return;
    const card = target.closest<HTMLElement>("[data-detail]");
    if (!card || !gridRef.current?.contains(card) || card.parentElement !== gridRef.current) return;
    const hit = target.closest("a, button, input, label, select, textarea, summary, [role='tab'], [role='tabpanel'], [data-figures]");
    if (hit && !hit.hasAttribute("data-expand")) return;
    if (String(window.getSelection?.() ?? "").length) return;
    open(card.dataset.detail as DetailKey);
  }

  /* 详情里的链接：阅读页在面板内打开（左上角“返回”回到库）；其他模块的页面切换到那个模块的详情。 */
  function onPanelClick(event: MouseEvent<HTMLElement>, entry: PanelEntry) {
    const anchor = (event.target as HTMLElement).closest<HTMLAnchorElement>(".dbody a[href]");
    if (!anchor) return;
    const href = anchor.getAttribute("href") ?? "";
    if (!href.startsWith("/") || anchor.target === "_blank") return;
    const path = href.split(/[?#]/)[0]!;
    const reading = /^\/(cases|learn)\/(daily|notes)\/([^/]+)$/.exec(path);
    if (reading) {
      event.preventDefault();
      event.stopPropagation();
      const sub: Sub = { kind: reading[1] === "cases" ? "case" : "lesson", id: decodeURIComponent(reading[3]!), personal: reading[2] === "notes" };
      setSubs((current) => ({ ...current, [entry.id]: sub }));
      return;
    }
    const key = pathToKey[path];
    if (key) {
      event.preventDefault();
      event.stopPropagation();
      if (key === entry.key) {
        if (subs[entry.id]) {
          if (!busy.current) closeSub(entry);
        } else if (entry.key === "learn" && !learnLibrary[entry.id]) {
          setLearnLibrary((current) => ({ ...current, [entry.id]: true }));
          panelNodes.current.get(entry.id)?.body?.scrollTo?.({ top: 0 });
        }
        return;
      }
      // 展开或切换的动画还没走完时，不叠加新的切换（也不离开首页）。
      if (!busy.current) switchTo(key);
    }
  }

  const portal = mounted && panels.length > 0 ? createPortal(
    <>
      <div ref={scrimRef} className="dscrim" role="presentation" onClick={close} />
      <div ref={stripRef} className="strip frost" role="toolbar" aria-label="其他模块">
        {order.map(({ key, label }) => (
          <button
            key={key}
            ref={(btn) => { const slot = slotRefs.current.get(key) ?? { btn: null, box: null }; slot.btn = btn; slotRefs.current.set(key, slot); }}
            className="slot"
            type="button"
            aria-label={`切换到${label}`}
            onClick={() => switchTo(key)}
          >
            <span ref={(box) => { const slot = slotRefs.current.get(key) ?? { btn: null, box: null }; slot.box = box; slotRefs.current.set(key, slot); }} className="slot-box" />
            <span className="slot-t">{label}</span>
          </button>
        ))}
      </div>
      {panels.map((entry) => {
        const label = order.find((item) => item.key === entry.key)?.label ?? entry.key;
        const sub = subs[entry.id] ?? null;
        const setNodes = (patch: Partial<{ node: HTMLElement | null; faceHost: HTMLElement | null; body: HTMLElement | null; bar: HTMLElement | null }>) => {
          const nodes = panelNodes.current.get(entry.id) ?? { node: null, faceHost: null, body: null, bar: null };
          Object.assign(nodes, patch);
          panelNodes.current.set(entry.id, nodes);
        };
        return (
          <section
            key={entry.id}
            ref={(node) => setNodes({ node })}
            className="dpanel"
            role="region"
            aria-label={`${label}详情`}
            tabIndex={-1}
            onClickCapture={(event) => onPanelClick(event, entry)}
          >
            <div ref={(faceHost) => setNodes({ faceHost })} className="dface-host" aria-hidden="true" />
            <div ref={(body) => setNodes({ body })} className="dbody" data-own-wheel="" inert={sub ? true : undefined}>
              <DetailView k={entry.key} showLearnLibrary={Boolean(learnLibrary[entry.id])} />
            </div>
            {sub ? <SubPanel sub={sub} /> : null}
            <div ref={(bar) => setNodes({ bar })} className="dbar">
              {sub ? (
                <button className="dbtn dbtn-back frost" type="button" onClick={() => closeSub(entry)}><ChevronLeft className="i" aria-hidden="true" />返回</button>
              ) : null}
              <Link className="dbtn frost" href={sub ? `/${sub.kind === "case" ? "cases" : "learn"}/${sub.personal ? "notes" : "daily"}/${encodeURIComponent(sub.id)}` : detailHref[entry.key]}>打开页面<ArrowUpRight className="i" aria-hidden="true" /></Link>
              <button className="dbtn dbtn-x frost" type="button" aria-label={`关闭${label}详情`} onClick={close}><X className="i" aria-hidden="true" /></button>
            </div>
          </section>
        );
      })}
    </>,
    document.body,
  ) : null;

  return (
    <div ref={hostRef} className="home-host">
      <HomeAura gridRef={gridRef} />
      <div onClick={onGridClick}>
        <GridSlot gridRef={gridRef}>{children}</GridSlot>
      </div>
      {portal}
    </div>
  );
}

/** 把 ref 交给页面里的 .grid（首页的卡片网格）。 */
function GridSlot({ gridRef, children }: { gridRef: React.RefObject<HTMLDivElement | null>; children: ReactNode }) {
  const holder = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    gridRef.current = holder.current?.querySelector<HTMLDivElement>(".grid") ?? null;
  });
  return <div ref={holder} className="home-grid-slot">{children}</div>;
}

/** 面板里的子页面（病例阅读等）：从右侧滑入，主内容稍向左退并变淡。尺寸跟随面板（CSS 100%）。 */
function SubPanel({ sub }: { sub: Sub }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    // 切换材料从正文顶部开始；窗口宽度变化时保留当前阅读位置。
    ref.current?.scrollTo?.({ top: 0 });
  }, [sub.id, sub.kind, sub.personal]);
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node || prefersReducedMotion() || !node.animate) return;
    const body = node.parentElement?.querySelector<HTMLElement>(":scope > .dbody:not(.dsub)");
    const { panel } = springsFor();
    node.animate([{ transform: "translateX(100%)" }, { transform: "translateX(0)" }], { duration: panel.duration, easing: panel.easing });
    body?.animate([{ transform: "translateX(0)", opacity: 1 }, { transform: "translateX(-18%)", opacity: 0.4 }], { duration: panel.duration, easing: panel.easing, fill: "forwards" });
  }, []);
  let reader: ReactNode;
  if (sub.kind === "case") {
    reader = <CaseReader key={sub.id} contentId={sub.id} personal={sub.personal} />;
  } else if (sub.personal) {
    reader = <PersonalEntryDetail kind="lesson" contentId={sub.id} />;
  } else {
    reader = <DailyLearningDetail kind="lesson" contentId={sub.id} />;
  }
  return (
    <div ref={ref} className="dbody dsub" data-own-wheel="">
      {reader}
    </div>
  );
}
