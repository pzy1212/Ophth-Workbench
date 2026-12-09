import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useRef, useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { useDialog } from "./use-dialog";

let frames: FrameRequestCallback[] = [];

function Dialog({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLElement>(null);
  useDialog(true, ref, onClose);
  return (
    <section ref={ref} role="dialog" aria-label="合成对话框">
      <input aria-label="标题" data-autofocus />
      <textarea aria-label="正文" />
      <button type="button">保存</button>
    </section>
  );
}

function Harness({ onClose }: { onClose: () => void }) {
  const [open, setOpen] = useState(false);
  const [tick, setTick] = useState(0);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>打开</button>
      <button type="button" data-testid="rerender" onClick={() => setTick(tick + 1)}>刷新 {tick}</button>
      {/* 每次渲染都传一个新的 onClose，模拟调用方的内联函数。 */}
      {open ? <Dialog onClose={() => { onClose(); setOpen(false); }} /> : null}
    </>
  );
}

const flushFrames = () => act(() => { const pending = frames; frames = []; pending.forEach((callback) => callback(0)); });

beforeEach(() => {
  frames = [];
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => frames.push(callback));
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("focuses the autofocus field, keeps focus through parent re-renders and returns it on Escape", () => {
  const onClose = vi.fn();
  render(<Harness onClose={onClose} />);
  const trigger = screen.getByRole("button", { name: "打开" });
  trigger.focus();
  fireEvent.click(trigger);
  flushFrames();
  expect(screen.getByRole("textbox", { name: "标题" })).toHaveFocus();

  const body = screen.getByRole("textbox", { name: "正文" });
  body.focus();
  fireEvent.click(screen.getByTestId("rerender"));
  body.focus();
  act(() => { screen.getByTestId("rerender").click(); });
  flushFrames();
  expect(body).toHaveFocus();
  expect(document.body.style.overflow).toBe("hidden");

  fireEvent.keyDown(document, { key: "Escape" });
  expect(onClose).toHaveBeenCalledOnce();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(trigger).toHaveFocus();
  expect(document.body.style.overflow).toBe("");
});

it("does not pull focus back when a field inside the dialog was chosen before the first frame", () => {
  render(<Harness onClose={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "打开" }));
  const body = screen.getByRole("textbox", { name: "正文" });
  body.focus();
  flushFrames();
  expect(body).toHaveFocus();
});
