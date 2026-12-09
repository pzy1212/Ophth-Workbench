import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LearningFigureViewer } from "./learning-figure-viewer";

const sources = [{ id: "synthetic-source", title: "Synthetic licensed teaching figure", pmcid: "PMC123456", pmid: null, doi: null, url: "https://example.com/source", publicationDate: null, accessedAt: "2026-10-27", license: "CC BY 4.0" }];
const figures = [1, 2].map((index) => ({ id: `synthetic-${index}`, sourceId: sources[0]!.id, figureNumber: `Figure ${index}`, caption: `Synthetic caption ${index}`, credit: "Synthetic Test Authors", license: "CC BY 4.0", url: `https://example.com/source#figure-${index}`, assetKey: String(index).repeat(64) }));
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); this.dispatchEvent(new Event("close")); };
});
afterEach(cleanup);

it("opens the contextual figure and keeps its inline image fixed when browsing other originals", () => {
  render(<LearningFigureViewer figures={figures} sources={sources} inlineFigureId="synthetic-2" />);
  const inline = screen.getByRole("figure", { name: "Figure 2 讲解配图" });
  const opener = within(inline).getByRole("button", { name: "查看Figure 2原图" });
  fireEvent.click(opener);
  const dialog = screen.getByRole("dialog");
  expect(within(dialog).getByRole("img", { name: "左侧 Figure 2" })).toBeVisible();
  fireEvent.change(within(dialog).getByLabelText("当前图像"), { target: { value: "0" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "关闭图像" }));
  expect(within(inline).getByRole("img")).toHaveAttribute("src", expect.stringContaining(figures[1]!.assetKey));
  fireEvent.click(opener);
  expect(within(screen.getByRole("dialog")).getByRole("img", { name: "左侧 Figure 2" })).toBeVisible();
});

it("shows source/license, selects an original figure, and supports zoom, keyboard pan, reset, comparison and focus recovery", () => {
  render(<LearningFigureViewer figures={figures} sources={sources} />);
  expect(screen.getAllByText("CC BY 4.0")[0]).toBeVisible();
  expect(screen.getAllByText("Synthetic caption 1").some((element) => element.closest("figcaption") !== null)).toBe(true);
  const nextFigure = screen.getByRole("button", { name: "选择Figure 2" });
  fireEvent.click(nextFigure);
  expect(nextFigure).toHaveAttribute("aria-pressed", "true");
  expect(nextFigure).toHaveAccessibleDescription(expect.stringContaining("Synthetic caption 2"));
  expect(screen.getAllByText("Synthetic caption 2").find((element) => element.closest("figcaption") !== null)).toBeVisible();
  const opener = screen.getByRole("button", { name: "放大查看" });
  fireEvent.click(opener);
  const dialog = screen.getByRole("dialog", { name: "原文图像" });
  fireEvent.click(within(dialog).getByRole("button", { name: "放大 左侧 Figure 2" }));
  expect(within(dialog).getByText("150%")).toBeVisible();
  const canvas = within(dialog).getByLabelText("左侧 Figure 2，滚轮缩放，放大后可拖动，方向键平移");
  fireEvent.keyDown(canvas, { key: "ArrowRight" });
  expect(canvas.firstElementChild).toHaveAttribute("style", expect.stringContaining("translate(30px, 0px)"));
  fireEvent.click(within(dialog).getByRole("button", { name: "重置 左侧 Figure 2" }));
  expect(within(dialog).getByText("100%")).toBeVisible();
  fireEvent.click(within(dialog).getByLabelText("并排对比"));
  expect(within(dialog).getAllByRole("group", { name: /缩放控制/ })).toHaveLength(2);
  fireEvent.click(within(dialog).getByRole("button", { name: "关闭图像" }));
  expect(opener).toHaveFocus();
});

it("zooms around the mouse position, prevents scrolling and respects fit/max limits", () => {
  render(<LearningFigureViewer figures={figures} sources={sources} />);
  fireEvent.doubleClick(screen.getByRole("button", { name: "选择Figure 1" }));
  const dialog = screen.getByRole("dialog", { name: "原文图像" });
  const canvas = within(dialog).getByLabelText("左侧 Figure 1，滚轮缩放，放大后可拖动，方向键平移");
  canvas.getBoundingClientRect = () => ({ x: 10, y: 20, left: 10, top: 20, right: 210, bottom: 220, width: 200, height: 200, toJSON: () => ({}) });
  const wheel = new WheelEvent("wheel", { deltaY: -100, clientX: 160, clientY: 170, bubbles: true, cancelable: true });
  fireEvent(canvas, wheel);
  expect(wheel.defaultPrevented).toBe(true);
  expect(within(dialog).getByText("122%")).toBeVisible();
  const transform = (canvas.firstElementChild as HTMLElement).style.transform.match(/translate\(([-\d.]+)px, ([-\d.]+)px\) scale\(([-\d.]+)\)/)!;
  expect(Number(transform[1]) + 50 * Number(transform[3])).toBeCloseTo(50);
  expect(Number(transform[2]) + 50 * Number(transform[3])).toBeCloseTo(50);
  for (let index = 0; index < 12; index += 1) fireEvent.wheel(canvas, { deltaY: -100 });
  expect(within(dialog).getByText("400%")).toBeVisible();
  for (let index = 0; index < 12; index += 1) fireEvent.wheel(canvas, { deltaY: 100 });
  expect(within(dialog).getByText("100%")).toBeVisible();
  expect(canvas.firstElementChild).toHaveAttribute("style", expect.stringContaining("translate(0px, 0px) scale(1)"));
});

it("handles line/page wheel units and keeps comparison canvases independent", () => {
  render(<LearningFigureViewer figures={figures} sources={sources} />);
  fireEvent.click(screen.getByRole("button", { name: "对比图像" }));
  const dialog = screen.getByRole("dialog", { name: "原文图像对比" });
  const left = within(dialog).getByLabelText("左侧 Figure 1，滚轮缩放，放大后可拖动，方向键平移");
  const right = within(dialog).getByLabelText("右侧 Figure 2，滚轮缩放，放大后可拖动，方向键平移");
  right.getBoundingClientRect = () => ({ x: 0, y: 0, left: 0, top: 0, right: 200, bottom: 300, width: 200, height: 300, toJSON: () => ({}) });
  fireEvent.wheel(left, { deltaY: -3, deltaMode: 1 });
  expect(within(dialog).getByText("110%")).toBeVisible();
  expect(right.firstElementChild).toHaveAttribute("style", expect.stringContaining("scale(1)"));
  const leftTransform = (left.firstElementChild as HTMLElement).style.transform;
  fireEvent.wheel(right, { deltaY: -1, deltaMode: 2 });
  expect(within(dialog).getByText("182%")).toBeVisible();
  expect((left.firstElementChild as HTMLElement).style.transform).toBe(leftTransform);
});

it("offers retry after an image failure and does not display a figure without a licensed local asset", () => {
  const view = render(<LearningFigureViewer figures={figures} sources={sources} />);
  fireEvent.click(screen.getByRole("button", { name: "放大查看" }));
  const dialog = screen.getByRole("dialog");
  fireEvent.error(within(dialog).getByRole("img"));
  fireEvent.click(within(dialog).getByRole("button", { name: "重试图片" }));
  expect(within(dialog).getByRole("img")).toHaveAttribute("src", expect.stringContaining("?retry=1"));
  view.rerender(<LearningFigureViewer figures={figures.map((figure) => ({ ...figure, license: null }))} sources={sources} />);
  expect(screen.queryByRole("img")).not.toBeInTheDocument();
  expect(screen.getByText("暂无可展示的原文配图")).toBeVisible();
});

it("toggles fullscreen via dialog.requestFullscreen and document.exitFullscreen and hides the button when unsupported", () => {
  const originalFullscreenEnabled = Object.getOwnPropertyDescriptor(document, "fullscreenEnabled");
  const originalFullscreenElement = Object.getOwnPropertyDescriptor(document, "fullscreenElement");
  const originalExitFullscreen = Object.getOwnPropertyDescriptor(document, "exitFullscreen");
  const originalRequestFullscreen = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, "requestFullscreen");
  let activeFullscreen: Element | null = null;
  const requestFullscreen = vi.fn(() => {
    activeFullscreen = document.querySelector("dialog");
    document.dispatchEvent(new Event("fullscreenchange"));
    return Promise.resolve();
  });
  const exitFullscreen = vi.fn(() => {
    activeFullscreen = null;
    document.dispatchEvent(new Event("fullscreenchange"));
    return Promise.resolve();
  });
  try {
    Object.defineProperty(document, "fullscreenEnabled", { configurable: true, value: true });
    Object.defineProperty(document, "fullscreenElement", { configurable: true, get: () => activeFullscreen });
    Object.defineProperty(document, "exitFullscreen", { configurable: true, value: exitFullscreen });
    Object.defineProperty(HTMLDialogElement.prototype, "requestFullscreen", { configurable: true, value: requestFullscreen });

    const view = render(<LearningFigureViewer figures={figures} sources={sources} />);
    fireEvent.click(screen.getByRole("button", { name: "放大查看" }));
    const dialog = screen.getByRole("dialog", { name: "原文图像" });
    const enterButton = within(dialog).getByRole("button", { name: "全屏查看" });
    expect(enterButton).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(enterButton);
    expect(requestFullscreen).toHaveBeenCalledTimes(1);
    expect(requestFullscreen.mock.contexts[0]).toBe(dialog);
    const exitButton = within(dialog).getByRole("button", { name: "退出全屏" });
    expect(exitButton).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(exitButton);
    expect(exitFullscreen).toHaveBeenCalledTimes(1);
    expect(within(dialog).getByRole("button", { name: "全屏查看" })).toHaveAttribute("aria-pressed", "false");

    Object.defineProperty(document, "fullscreenEnabled", { configurable: true, value: false });
    act(() => { document.dispatchEvent(new Event("fullscreenchange")); });
    expect(within(dialog).queryByRole("button", { name: /全屏/ })).not.toBeInTheDocument();
    view.unmount();

    render(<LearningFigureViewer figures={figures} sources={sources} />);
    fireEvent.click(screen.getByRole("button", { name: "放大查看" }));
    expect(within(screen.getByRole("dialog")).queryByRole("button", { name: /全屏/ })).not.toBeInTheDocument();
  } finally {
    if (originalFullscreenEnabled) Object.defineProperty(document, "fullscreenEnabled", originalFullscreenEnabled);
    else Reflect.deleteProperty(document, "fullscreenEnabled");
    if (originalFullscreenElement) Object.defineProperty(document, "fullscreenElement", originalFullscreenElement);
    else Reflect.deleteProperty(document, "fullscreenElement");
    if (originalExitFullscreen) Object.defineProperty(document, "exitFullscreen", originalExitFullscreen);
    else Reflect.deleteProperty(document, "exitFullscreen");
    if (originalRequestFullscreen) Object.defineProperty(HTMLDialogElement.prototype, "requestFullscreen", originalRequestFullscreen);
    else Reflect.deleteProperty(HTMLDialogElement.prototype, "requestFullscreen");
  }
});

it("closes the dialog on backdrop click while keeping clicks inside dialog content open", () => {
  render(<LearningFigureViewer figures={figures} sources={sources} />);
  const opener = screen.getByRole("button", { name: "放大查看" });
  fireEvent.click(opener);
  const dialog = screen.getByRole("dialog", { name: "原文图像" });
  fireEvent.click(within(dialog).getByRole("heading", { name: "原文图像" }));
  fireEvent.click(within(dialog).getByLabelText("左侧 Figure 1，滚轮缩放，放大后可拖动，方向键平移"));
  expect(dialog).toHaveAttribute("open");
  fireEvent.click(dialog);
  expect(dialog).not.toHaveAttribute("open");
  expect(opener).toHaveFocus();
});

it("preserves proportional pan when zooming out or in until returning to 100%", () => {
  render(<LearningFigureViewer figures={figures} sources={sources} />);
  fireEvent.click(screen.getByRole("button", { name: "放大查看" }));
  const dialog = screen.getByRole("dialog", { name: "原文图像" });
  const zoomIn = within(dialog).getByRole("button", { name: "放大 左侧 Figure 1" });
  const zoomOut = within(dialog).getByRole("button", { name: "缩小 左侧 Figure 1" });
  const canvas = within(dialog).getByLabelText("左侧 Figure 1，滚轮缩放，放大后可拖动，方向键平移");
  fireEvent.click(zoomIn);
  fireEvent.click(zoomIn);
  expect(within(dialog).getByText("200%")).toBeVisible();
  fireEvent.keyDown(canvas, { key: "ArrowRight" });
  fireEvent.keyDown(canvas, { key: "ArrowRight" });
  fireEvent.keyDown(canvas, { key: "ArrowDown" });
  expect(canvas.firstElementChild).toHaveAttribute("style", expect.stringContaining("translate(60px, 30px) scale(2)"));

  fireEvent.click(zoomOut);
  expect(within(dialog).getByText("150%")).toBeVisible();
  expect(canvas.firstElementChild).toHaveAttribute("style", expect.stringContaining("translate(45px, 22.5px) scale(1.5)"));

  fireEvent.click(zoomIn);
  expect(within(dialog).getByText("200%")).toBeVisible();
  expect(canvas.firstElementChild).toHaveAttribute("style", expect.stringContaining("translate(60px, 30px) scale(2)"));

  fireEvent.click(zoomOut);
  fireEvent.click(zoomOut);
  expect(within(dialog).getByText("100%")).toBeVisible();
  expect(canvas.firstElementChild).toHaveAttribute("style", expect.stringContaining("translate(0px, 0px) scale(1)"));
});

it("supports keyboard +, =, -, and 0 zoom and reset shortcuts on the canvas", () => {
  render(<LearningFigureViewer figures={figures} sources={sources} />);
  fireEvent.click(screen.getByRole("button", { name: "放大查看" }));
  const dialog = screen.getByRole("dialog", { name: "原文图像" });
  const canvas = within(dialog).getByLabelText("左侧 Figure 1，滚轮缩放，放大后可拖动，方向键平移");

  const plus = new KeyboardEvent("keydown", { key: "+", bubbles: true, cancelable: true });
  fireEvent(canvas, plus);
  expect(plus.defaultPrevented).toBe(true);
  expect(within(dialog).getByText("150%")).toBeVisible();

  const equals = new KeyboardEvent("keydown", { key: "=", bubbles: true, cancelable: true });
  fireEvent(canvas, equals);
  expect(equals.defaultPrevented).toBe(true);
  expect(within(dialog).getByText("200%")).toBeVisible();

  fireEvent.keyDown(canvas, { key: "ArrowRight" });
  fireEvent.keyDown(canvas, { key: "ArrowRight" });
  expect(canvas.firstElementChild).toHaveAttribute("style", expect.stringContaining("translate(60px, 0px) scale(2)"));

  const minus = new KeyboardEvent("keydown", { key: "-", bubbles: true, cancelable: true });
  fireEvent(canvas, minus);
  expect(minus.defaultPrevented).toBe(true);
  expect(within(dialog).getByText("150%")).toBeVisible();
  expect(canvas.firstElementChild).toHaveAttribute("style", expect.stringContaining("translate(45px, 0px) scale(1.5)"));

  const reset = new KeyboardEvent("keydown", { key: "0", bubbles: true, cancelable: true });
  fireEvent(canvas, reset);
  expect(reset.defaultPrevented).toBe(true);
  expect(within(dialog).getByText("100%")).toBeVisible();
  expect(canvas.firstElementChild).toHaveAttribute("style", expect.stringContaining("translate(0px, 0px) scale(1)"));
});

it("scales smoothly with two-pointer pinch zoom and keeps single-pointer pan working", () => {
  const dispatchPointer = (target: Element, type: string, init: { pointerId: number; clientX: number; clientY: number }) => {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: init.clientX, clientY: init.clientY });
    Object.defineProperty(event, "pointerId", { value: init.pointerId });
    Object.defineProperty(event, "pointerType", { value: "touch" });
    fireEvent(target, event);
  };
  render(<LearningFigureViewer figures={figures} sources={sources} />);
  fireEvent.click(screen.getByRole("button", { name: "放大查看" }));
  const dialog = screen.getByRole("dialog", { name: "原文图像" });
  const canvas = within(dialog).getByLabelText("左侧 Figure 1，滚轮缩放，放大后可拖动，方向键平移");
  canvas.getBoundingClientRect = () => ({ x: 0, y: 0, left: 0, top: 0, right: 200, bottom: 200, width: 200, height: 200, toJSON: () => ({}) });

  dispatchPointer(canvas, "pointerdown", { pointerId: 1, clientX: 130, clientY: 150 });
  dispatchPointer(canvas, "pointerdown", { pointerId: 2, clientX: 170, clientY: 150 });
  dispatchPointer(canvas, "pointermove", { pointerId: 1, clientX: 110, clientY: 150 });
  dispatchPointer(canvas, "pointermove", { pointerId: 2, clientX: 190, clientY: 150 });
  expect(within(dialog).getByText("200%")).toBeVisible();
  expect(canvas.firstElementChild).toHaveAttribute("style", expect.stringContaining("translate(-50px, -50px) scale(2)"));

  dispatchPointer(canvas, "pointerup", { pointerId: 2, clientX: 190, clientY: 150 });
  dispatchPointer(canvas, "pointerup", { pointerId: 1, clientX: 110, clientY: 150 });

  // Single-pointer drag still pans when zoomed in.
  dispatchPointer(canvas, "pointerdown", { pointerId: 3, clientX: 100, clientY: 100 });
  dispatchPointer(canvas, "pointermove", { pointerId: 3, clientX: 125, clientY: 115 });
  dispatchPointer(canvas, "pointerup", { pointerId: 3, clientX: 125, clientY: 115 });
  expect(canvas.firstElementChild).toHaveAttribute("style", expect.stringContaining("translate(-25px, -35px) scale(2)"));

  // Pinching back down clamps to 100% and resets translation.
  dispatchPointer(canvas, "pointerdown", { pointerId: 4, clientX: 60, clientY: 100 });
  dispatchPointer(canvas, "pointerdown", { pointerId: 5, clientX: 140, clientY: 100 });
  dispatchPointer(canvas, "pointermove", { pointerId: 4, clientX: 90, clientY: 100 });
  dispatchPointer(canvas, "pointermove", { pointerId: 5, clientX: 110, clientY: 100 });
  dispatchPointer(canvas, "pointercancel", { pointerId: 4, clientX: 90, clientY: 100 });
  dispatchPointer(canvas, "pointercancel", { pointerId: 5, clientX: 110, clientY: 100 });
  expect(within(dialog).getByText("100%")).toBeVisible();
  expect(canvas.firstElementChild).toHaveAttribute("style", expect.stringContaining("translate(0px, 0px) scale(1)"));
});
