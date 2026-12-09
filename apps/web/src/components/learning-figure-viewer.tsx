"use client";

import type { DailyLearningFigure, DailyLearningSource } from "@ophth-workbench/shared";
import { Button } from "@ophth-workbench/ui";
import { Columns2, Maximize2, Minimize2, RotateCcw, X, ZoomIn, ZoomOut } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore, type PointerEvent } from "react";

import styles from "./learning-figure-viewer.module.css";

type ViewState = { scale: number; x: number; y: number };

function stepZoom(previous: ViewState, delta: number): ViewState {
  const scale = Math.max(1, Math.min(4, previous.scale + delta));
  if (scale === previous.scale) return previous;
  if (scale === 1) return { scale: 1, x: 0, y: 0 };
  const ratio = scale / previous.scale;
  return { scale, x: previous.x * ratio, y: previous.y * ratio };
}

function subscribeFullscreen(onStoreChange: () => void) {
  if (typeof document === "undefined") return () => {};
  document.addEventListener("fullscreenchange", onStoreChange);
  return () => document.removeEventListener("fullscreenchange", onStoreChange);
}

export const learningFigureUrl = (figure: DailyLearningFigure) => figure.assetKey ? `/api/sync/learning/media/${figure.assetKey}` : null;
const label = (figure: DailyLearningFigure, index: number) => figure.figureNumber ?? `原文图 ${index + 1}`;

function SourceCredit({ figure, sources }: { figure: DailyLearningFigure; sources: readonly DailyLearningSource[] }) {
  const source = sources.find((item) => item.id === figure.sourceId);
  return <p className={styles.credit}>
    {source ? <a href={figure.url ?? source.url} target="_blank" rel="noopener noreferrer">{source.pmcid ?? source.title} · 原图出处</a> : null}
    <span>{figure.license ?? "许可未报告"}</span>
    {figure.credit ? <span>{figure.credit}</span> : null}
    {figure.assetKey && figure.license && figure.credit ? <span>来源：NLM / PMC · 原图未修改</span> : null}
  </p>;
}

function FigureCaption({ figure, name, sources, id }: { figure: DailyLearningFigure; name: string; sources: readonly DailyLearningSource[]; id?: string }) {
  return <figcaption id={id} className={styles.figureCaption}>
    <strong>{name} · 原文图注</strong>
    <p className={styles.caption}>{figure.caption}</p>
    <SourceCredit figure={figure} sources={sources} />
  </figcaption>;
}

function FigureImage({ figure, name, className, allowRetry = true }: { figure: DailyLearningFigure; name: string; className?: string; allowRetry?: boolean }) {
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const src = learningFigureUrl(figure);
  if (!src) return <span className={styles.empty}>原文配图尚未就绪</span>;
  if (failed) return <span className={styles.empty} role="status">图片读取失败{allowRetry ? <Button variant="ghost" size="sm" onClick={(event) => { event.stopPropagation(); setFailed(false); setAttempt(attempt + 1); }}>重试图片</Button> : null}</span>;
  // Authenticated same-origin media needs the browser session cookie; the Next
  // image optimizer cannot forward that session when it requests the asset.
  // eslint-disable-next-line @next/next/no-img-element
  return <img className={className} src={`${src}${attempt ? `?retry=${attempt}` : ""}`} alt={name} loading="lazy" decoding="async" draggable={false} onError={() => setFailed(true)} />;
}

function ImageCanvas({ figure, name, sources }: { figure: DailyLearningFigure; name: string; sources: readonly DailyLearningSource[] }) {
  const [view, setView] = useState<ViewState>({ scale: 1, x: 0, y: 0 });
  const canvasRef = useRef<HTMLDivElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const drag = useRef<{ pointerId: number; x: number; y: number; originX: number; originY: number } | null>(null);
  const pinch = useRef<{ distance: number; midX: number; midY: number } | null>(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const wheel = (event: WheelEvent) => {
      if (!event.deltaY) return;
      event.preventDefault();
      drag.current = null;
      const rect = canvas.getBoundingClientRect();
      const x = event.clientX - rect.left - rect.width / 2;
      const y = event.clientY - rect.top - rect.height / 2;
      const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? rect.height : 1);
      const factor = Math.exp(-Math.max(-300, Math.min(300, delta)) / 500);
      setView((previous) => {
        const scale = Math.max(1, Math.min(4, previous.scale * factor));
        if (scale === previous.scale) return previous;
        if (scale === 1) return { scale: 1, x: 0, y: 0 };
        const ratio = scale / previous.scale;
        return { scale, x: x - (x - previous.x) * ratio, y: y - (y - previous.y) * ratio };
      });
    };
    // A non-passive listener keeps image zoom from scrolling the dialog/page.
    canvas.addEventListener("wheel", wheel, { passive: false });
    return () => canvas.removeEventListener("wheel", wheel);
  }, []);
  function startPinch() {
    const [first, second] = [...pointers.current.values()];
    if (!first || !second) {
      pinch.current = null;
      return;
    }
    pinch.current = {
      distance: Math.hypot(second.x - first.x, second.y - first.y),
      midX: (first.x + second.x) / 2,
      midY: (first.y + second.y) / 2,
    };
  }
  function pointerDown(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    try {
      event.currentTarget.setPointerCapture?.(event.pointerId);
    } catch {
      // Ignore capture failures for synthetic pointer events.
    }
    if (pointers.current.size >= 2) {
      drag.current = null;
      if (pointers.current.size === 2) startPinch();
      return;
    }
    pinch.current = null;
    if (view.scale <= 1) return;
    drag.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, originX: view.x, originY: view.y };
  }
  function pointerMove(event: PointerEvent<HTMLDivElement>) {
    if (!pointers.current.has(event.pointerId)) return;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.current.size >= 2) {
      drag.current = null;
      const [first, second] = [...pointers.current.values()];
      if (!first || !second) return;
      const distance = Math.hypot(second.x - first.x, second.y - first.y);
      const midX = (first.x + second.x) / 2;
      const midY = (first.y + second.y) / 2;
      const previousPinch = pinch.current;
      pinch.current = { distance, midX, midY };
      if (!previousPinch || previousPinch.distance <= 0 || distance <= 0) return;
      const factor = distance / previousPinch.distance;
      const rect = event.currentTarget.getBoundingClientRect();
      const centerX = rect.left + rect.width / 2;
      const centerY = rect.top + rect.height / 2;
      const prevRelX = previousPinch.midX - centerX;
      const prevRelY = previousPinch.midY - centerY;
      const nextRelX = midX - centerX;
      const nextRelY = midY - centerY;
      setView((previous) => {
        const scale = Math.max(1, Math.min(4, previous.scale * factor));
        if (scale === 1) return { scale: 1, x: 0, y: 0 };
        const ratio = scale / previous.scale;
        return { scale, x: nextRelX - (prevRelX - previous.x) * ratio, y: nextRelY - (prevRelY - previous.y) * ratio };
      });
      return;
    }
    if (drag.current && drag.current.pointerId === event.pointerId) {
      const activeDrag = drag.current;
      const nextX = activeDrag.originX + event.clientX - activeDrag.x;
      const nextY = activeDrag.originY + event.clientY - activeDrag.y;
      setView((previous) => ({ ...previous, x: nextX, y: nextY }));
    }
  }
  function pointerEnd(event: PointerEvent<HTMLDivElement>) {
    pointers.current.delete(event.pointerId);
    if (drag.current?.pointerId === event.pointerId) drag.current = null;
    if (pointers.current.size === 2) {
      startPinch();
    } else if (pointers.current.size < 2) {
      pinch.current = null;
    }
    if (pointers.current.size === 0) drag.current = null;
  }
  return <div className={styles.canvasColumn}>
    <div className={styles.tools} role="group" aria-label={`${name} 缩放控制`}>
      <Button size="sm" variant="ghost" aria-label={`缩小 ${name}`} disabled={view.scale <= 1} onClick={() => setView((previous) => stepZoom(previous, -0.5))}><ZoomOut size={15} /></Button>
      <output aria-live="polite">{Math.round(view.scale * 100)}%</output>
      <Button size="sm" variant="ghost" aria-label={`放大 ${name}`} disabled={view.scale >= 4} onClick={() => setView((previous) => stepZoom(previous, 0.5))}><ZoomIn size={15} /></Button>
      <Button size="sm" variant="ghost" aria-label={`重置 ${name}`} onClick={() => setView({ scale: 1, x: 0, y: 0 })}><RotateCcw size={15} /></Button>
    </div>
    <div ref={canvasRef} className={styles.canvas} data-zoomed={view.scale > 1} tabIndex={0} aria-label={`${name}，滚轮缩放，放大后可拖动，方向键平移`}
      onPointerDown={pointerDown} onPointerUp={pointerEnd} onPointerCancel={pointerEnd} onPointerMove={pointerMove}
      onKeyDown={(event) => {
        if (event.ctrlKey || event.metaKey || event.altKey) return;
        if (event.key === "+" || event.key === "=") {
          event.preventDefault();
          setView((previous) => stepZoom(previous, 0.5));
          return;
        }
        if (event.key === "-") {
          event.preventDefault();
          setView((previous) => stepZoom(previous, -0.5));
          return;
        }
        if (event.key === "0") {
          event.preventDefault();
          setView({ scale: 1, x: 0, y: 0 });
          return;
        }
        if (view.scale <= 1 || !["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key)) return;
        event.preventDefault();
        setView((previous) => previous.scale <= 1 ? previous : {
          ...previous,
          x: previous.x + (event.key === "ArrowLeft" ? -30 : event.key === "ArrowRight" ? 30 : 0),
          y: previous.y + (event.key === "ArrowUp" ? -30 : event.key === "ArrowDown" ? 30 : 0),
        });
      }}>
      <div className={styles.transform} style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }}><FigureImage figure={figure} name={name} /></div>
    </div>
    <p className={styles.caption}>{figure.caption}</p>
    <SourceCredit figure={figure} sources={sources} />
  </div>;
}

export function LearningFigureViewer({ figures, sources, thumbnail = false, inlineFigureId }: { figures: readonly DailyLearningFigure[]; sources: readonly DailyLearningSource[]; thumbnail?: boolean; inlineFigureId?: string }) {
  const usable = figures.filter((figure) => learningFigureUrl(figure) && figure.license && figure.credit && sources.some((source) => source.id === figure.sourceId));
  const [index, setIndex] = useState(0);
  const [compare, setCompare] = useState(false);
  const [other, setOther] = useState(1);
  const dialog = useRef<HTMLDialogElement | null>(null);
  const [dialogElement, setDialogElement] = useState<HTMLDialogElement | null>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  const titleId = useId();
  const setDialogRef = useCallback((node: HTMLDialogElement | null) => {
    dialog.current = node;
    setDialogElement(node);
  }, []);
  const isFullscreen = useSyncExternalStore(
    subscribeFullscreen,
    () => Boolean(dialogElement && typeof document !== "undefined" && document.fullscreenElement === dialogElement),
    () => false,
  );
  const canFullscreen = useSyncExternalStore(
    subscribeFullscreen,
    () => Boolean(typeof document !== "undefined" && document.fullscreenEnabled && typeof dialogElement?.requestFullscreen === "function"),
    () => false,
  );
  const inlineFigure = figures.find((item) => item.id === inlineFigureId && sources.some((source) => source.id === item.sourceId));
  const inlineIndex = inlineFigure ? usable.indexOf(inlineFigure) : -1;
  const inlineLabel = inlineFigure ? label(inlineFigure, figures.indexOf(inlineFigure)) : "";
  if (inlineFigure && inlineIndex < 0) return <figure className={styles.inlineFigure} aria-label={`${inlineLabel} 讲解配图`}>
    <p className={styles.caption}>原图可在来源页面查看。</p>
    <FigureCaption figure={inlineFigure} name={inlineLabel} sources={sources} />
  </figure>;
  const figure = usable[index] ?? usable[0];
  if (!figure) return <div className={thumbnail ? styles.emptyThumbnail : styles.empty}>暂无可展示的原文配图</div>;
  function open(comparison: boolean, button: HTMLButtonElement, figureIndex = index) {
    opener.current = button;
    setIndex(figureIndex);
    setCompare(comparison);
    setOther(figureIndex === 0 ? 1 : 0);
    dialog.current?.showModal();
  }
  function toggleFullscreen() {
    const node = dialog.current;
    if (!node) return;
    try {
      if (isFullscreen) {
        if (typeof document.exitFullscreen === "function") {
          void Promise.resolve(document.exitFullscreen()).catch(() => {});
        }
      } else if (typeof node.requestFullscreen === "function") {
        void Promise.resolve(node.requestFullscreen()).catch(() => {});
      }
    } catch {
      // Ignore fullscreen transitions blocked by browser policy.
    }
  }
  const selectedIndex = usable.indexOf(figure);
  const selectedLabel = label(figure, selectedIndex);
  const captionId = `${titleId}-caption`;
  return <div className={thumbnail && !inlineFigure ? `${styles.viewer} ${styles.viewerFill}` : styles.viewer}>
    {inlineFigure ? <figure className={styles.inlineFigure} aria-label={`${inlineLabel} 讲解配图`}>
      <button className={styles.inlineImage} type="button" aria-label={`查看${inlineLabel}原图`} aria-describedby={captionId} onClick={(event) => open(false, event.currentTarget, inlineIndex)}><FigureImage figure={inlineFigure} name={`${inlineLabel}原文配图`} allowRetry={false} /><span><Maximize2 size={14} /> 放大查看</span></button>
      {usable.length > 1 ? <div className={styles.actions}><Button size="sm" variant="ghost" leadingIcon={<Columns2 size={14} />} onClick={(event) => open(true, event.currentTarget, inlineIndex)}>对比图像</Button></div> : null}
      <FigureCaption figure={inlineFigure} name={inlineLabel} sources={sources} id={captionId} />
    </figure> : thumbnail ? <button className={styles.thumbnail} type="button" aria-label={`查看${selectedLabel}原图`} onClick={(event) => open(false, event.currentTarget)}><FigureImage figure={figure} name={`${selectedLabel}原文配图`} allowRetry={false} /><span><Maximize2 size={12} /> 原图</span></button> : <figure>
      <div className={styles.filmstrip} role="group" aria-label="原文配图">
        {usable.slice(0, 5).map((item, itemIndex) => <button key={item.id} type="button" className={styles.film} aria-label={`选择${label(item, itemIndex)}`} aria-describedby={selectedIndex === itemIndex ? captionId : undefined} aria-pressed={selectedIndex === itemIndex} onClick={() => setIndex(itemIndex)} onDoubleClick={(event) => open(false, event.currentTarget, itemIndex)}>
          <FigureImage figure={item} name={`${label(item, itemIndex)}原文配图`} allowRetry={false} /><span>{label(item, itemIndex)}</span>
        </button>)}
      </div>
      <div className={styles.actions}><Button size="sm" variant="ghost" leadingIcon={<Maximize2 size={14} />} onClick={(event) => open(false, event.currentTarget)}>放大查看</Button>{usable.length > 1 ? <Button size="sm" variant="ghost" leadingIcon={<Columns2 size={14} />} onClick={(event) => open(true, event.currentTarget)}>对比图像</Button> : null}</div>
      <FigureCaption figure={figure} name={selectedLabel} sources={sources} id={captionId} />
    </figure>}
    <dialog
      ref={setDialogRef}
      className={styles.dialog}
      aria-labelledby={titleId}
      onClick={(event) => { if (event.target === dialog.current) dialog.current.close(); }}
      onClose={() => {
        if (typeof document !== "undefined" && document.fullscreenElement === dialog.current && typeof document.exitFullscreen === "function") {
          try {
            void Promise.resolve(document.exitFullscreen()).catch(() => {});
          } catch {
            // Ignore fullscreen exit failures when closing the dialog.
          }
        }
        opener.current?.focus();
      }}
    >
      <div className={styles.dialogInner}>
        <header className={styles.dialogHeader}>
          <h2 id={titleId}>{compare ? "原文图像对比" : "原文图像"}</h2>
          <div className={styles.dialogActions}>
            {canFullscreen ? <Button variant="ghost" size="sm" aria-label={isFullscreen ? "退出全屏" : "全屏查看"} aria-pressed={isFullscreen} onClick={toggleFullscreen}>{isFullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}</Button> : null}
            <Button variant="ghost" size="sm" aria-label="关闭图像" onClick={() => dialog.current?.close()}><X size={18} /></Button>
          </div>
        </header>
        <div className={styles.selectors}>
          <label>当前图像<select className="select" value={selectedIndex} onChange={(event) => setIndex(Number(event.target.value))}>{usable.map((item, itemIndex) => <option key={item.id} value={itemIndex}>{label(item, itemIndex)} · {sources.find((source) => source.id === item.sourceId)?.pmcid ?? "原文"}</option>)}</select></label>
          {usable.length > 1 ? <label className={styles.compareToggle}><input type="checkbox" checked={compare} onChange={(event) => { setCompare(event.target.checked); setOther(selectedIndex === 0 ? 1 : 0); }} />并排对比</label> : null}
          {compare ? <label>对比图像<select className="select" value={other} onChange={(event) => setOther(Number(event.target.value))}>{usable.map((item, itemIndex) => <option key={item.id} value={itemIndex}>{label(item, itemIndex)} · {sources.find((source) => source.id === item.sourceId)?.pmcid ?? "原文"}</option>)}</select></label> : null}
        </div>
        <div className={styles.canvases} data-comparing={compare}>
          <ImageCanvas key={`left-${figure.id}`} figure={figure} name={`左侧 ${selectedLabel}`} sources={sources} />
          {compare && usable[other] ? <ImageCanvas key={`right-${usable[other].id}`} figure={usable[other]} name={`右侧 ${label(usable[other], other)}`} sources={sources} /> : null}
        </div>
      </div>
    </dialog>
  </div>;
}
