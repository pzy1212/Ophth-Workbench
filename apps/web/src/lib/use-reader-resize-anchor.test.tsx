import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { useReaderResizeAnchor } from "./use-reader-resize-anchor";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  Reflect.deleteProperty(document, "elementFromPoint");
});

it("restores the same point in a rewrapped paragraph inside the home detail without scrolling the background", () => {
  vi.useFakeTimers();
  const panel = document.createElement("div");
  panel.className = "dsub";
  const reader = document.createElement("div");
  reader.innerHTML = '<article class="art-card"><p>合成病例段落</p></article>';
  panel.append(reader);
  panel.scrollTop = 320;
  const article = reader.querySelector("article")!;
  const paragraph = reader.querySelector("p")!;
  const width = vi.spyOn(reader, "clientWidth", "get").mockReturnValue(390);
  vi.spyOn(panel, "getBoundingClientRect").mockReturnValue(new DOMRect(8, 20, 390, 600));
  vi.spyOn(article, "getBoundingClientRect").mockReturnValue(new DOMRect(20, -200, 350, 1600));
  const bounds = vi.spyOn(paragraph, "getBoundingClientRect").mockReturnValue(new DOMRect(20, 120, 350, 100));
  const hitTest = vi.fn(() => paragraph);
  Object.defineProperty(document, "elementFromPoint", { configurable: true, value: hitTest });
  const scroll = vi.fn();
  panel.scrollBy = scroll;
  const backgroundScroll = vi.spyOn(window, "scrollBy").mockImplementation(() => {});
  renderHook(() => useReaderResizeAnchor({ current: reader }, "synthetic-case"));
  vi.advanceTimersToNextFrame();

  expect(hitTest).toHaveBeenCalledWith(195, 170);
  width.mockReturnValue(700);
  bounds.mockReturnValue(new DOMRect(20, 40, 660, 60));
  window.dispatchEvent(new Event("resize"));
  vi.advanceTimersToNextFrame();
  expect(scroll).toHaveBeenCalledWith({ top: -100, behavior: "instant" });
  expect(backgroundScroll).not.toHaveBeenCalled();

  scroll.mockClear();
  window.dispatchEvent(new Event("resize"));
  vi.advanceTimersToNextFrame();
  expect(scroll).not.toHaveBeenCalled();
});
