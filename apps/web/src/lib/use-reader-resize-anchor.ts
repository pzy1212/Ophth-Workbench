"use client";

import { useEffect, type RefObject } from "react";

/** Keep the paragraph at the reading line in view when folding rewraps an article. */
export function useReaderResizeAnchor(readerRef: RefObject<HTMLDivElement | null>, contentId: string) {
  useEffect(() => {
    const reader = readerRef.current;
    if (!reader || typeof document.elementFromPoint !== "function") return;

    const panel = reader.closest<HTMLElement>(".dsub");
    const scroller = panel ?? window;
    const pageBar = panel ? null : document.querySelector<HTMLElement>("header.mbar");
    let width = reader.clientWidth;
    let frame = 0;
    let anchor: { element: Element; fraction: number } | null = null;

    function update() {
      frame = 0;
      if (!reader) return;
      const resized = width !== reader.clientWidth;
      width = reader.clientWidth;
      if (document.querySelector('dialog[open], [role="dialog"][aria-modal="true"]') ||
          document.activeElement?.matches('textarea, input, select, [contenteditable="true"]')) {
        anchor = null;
        return;
      }

      const panelBounds = panel?.getBoundingClientRect();
      const line = Math.max(
        (panelBounds?.top ?? 0) + (panelBounds?.height ?? window.innerHeight) / 4,
        (pageBar?.getBoundingClientRect().bottom ?? 0) + 1,
      );
      if (resized && anchor && reader.contains(anchor.element)) {
        const box = anchor.element.getBoundingClientRect();
        const delta = box.top + box.height * anchor.fraction - line;
        if (box.height > 0 && Math.abs(delta) >= 1) scroller.scrollBy({ top: delta, behavior: "instant" });
      }

      anchor = null;
      if ((panel?.scrollTop ?? window.scrollY) <= 0) return;
      const article = reader.querySelector("article.art-card");
      if (!article) return;
      const bounds = article.getBoundingClientRect();
      if (line < bounds.top || line >= bounds.bottom) return;
      const hit = document.elementFromPoint(bounds.left + bounds.width / 2, line);
      const element = hit?.closest("p, li, h2, h3, figure, tr, blockquote, .note-body, .art-sec");
      if (element && article.contains(element)) {
        const box = element.getBoundingClientRect();
        if (box.height > 0) anchor = { element, fraction: (line - box.top) / box.height };
      }
    }

    function schedule() {
      if (!frame) frame = window.requestAnimationFrame(update);
    }

    schedule();
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(schedule) : null;
    observer?.observe(reader);
    scroller.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      window.cancelAnimationFrame(frame);
      observer?.disconnect();
      scroller.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, [readerRef, contentId]);
}
