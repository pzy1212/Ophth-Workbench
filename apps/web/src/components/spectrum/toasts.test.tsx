import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ToastProvider, useActionToast, type SavedToastInput } from "./toasts";

type Notify = (input: SavedToastInput | string) => void;
let notify: Notify = () => {};
const capture = (next: Notify) => { notify = next; };

function Probe({ persistence, onReady }: { persistence: string; onReady: (next: Notify) => void }) {
  const send = useActionToast(persistence);
  useEffect(() => onReady(send), [onReady, send]);
  return <main id="main-content" tabIndex={-1}><button type="button">合成操作</button></main>;
}

function renderToasts(persistence = "saved") {
  return render(<ToastProvider><Probe persistence={persistence} onReady={capture} /></ToastProvider>);
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("action toasts", () => {
  it("confirms a saved change with a check and dismisses itself", () => {
    renderToasts();
    act(() => notify({ message: "已保存合成记录", claimsSaved: true }));
    const status = screen.getByRole("status");
    expect(status).toHaveTextContent("已保存合成记录");
    expect(status.querySelector(".ok-dot")).not.toHaveClass("warn");
    act(() => vi.advanceTimersByTime(4_600));
    expect(status).not.toHaveTextContent("已保存合成记录");
  });

  it("does not claim a save when the change is only kept in memory", () => {
    renderToasts("memory-only");
    act(() => notify({ message: "已保存合成记录", claimsSaved: true }));
    const status = screen.getByRole("status");
    expect(status).toHaveTextContent("当前更改仅保留在页面内存，尚未保存到浏览器。");
    expect(status).not.toHaveTextContent("已保存合成记录");
    expect(status.querySelector(".ok-dot")).toHaveClass("warn");
  });

  it("marks unfinished results with a warning instead of a completion check", () => {
    renderToasts();
    act(() => notify({ message: "合成记录已不存在", tone: "warn" }));
    expect(screen.getByRole("status").querySelector(".ok-dot")).toHaveClass("warn");
  });

  it("shows one toast at a time so an outdated undo cannot run", () => {
    const first = vi.fn();
    renderToasts();
    act(() => notify({ message: "已删除合成甲", undo: first }));
    act(() => notify({ message: "已删除合成乙", undo: vi.fn() }));
    expect(screen.getByRole("status")).not.toHaveTextContent("已删除合成甲");
    expect(screen.getAllByRole("button", { name: "撤销" })).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "撤销" }));
    expect(first).not.toHaveBeenCalled();
  });

  it("focuses undo after a deletion, pauses while focused and returns focus to the page after undo", () => {
    const undo = vi.fn();
    renderToasts();
    act(() => notify({ message: "已删除合成记录", undo, focusUndo: true }));
    const button = screen.getByRole("button", { name: "撤销" });
    expect(button).toHaveFocus();
    act(() => vi.advanceTimersByTime(10_000));
    expect(screen.getByRole("button", { name: "撤销" })).toBe(button);
    fireEvent.click(button);
    expect(undo).toHaveBeenCalledOnce();
    expect(screen.queryByRole("button", { name: "撤销" })).not.toBeInTheDocument();
    expect(document.getElementById("main-content")).toHaveFocus();
  });

  it("pauses while the pointer rests on the toast and resumes after it leaves", () => {
    renderToasts();
    act(() => notify("已导出合成报表"));
    const toast = screen.getByText("已导出合成报表").closest(".toast2")!;
    fireEvent.pointerEnter(toast);
    act(() => vi.advanceTimersByTime(20_000));
    expect(screen.getByRole("status")).toHaveTextContent("已导出合成报表");
    fireEvent.pointerLeave(toast);
    act(() => vi.advanceTimersByTime(4_600));
    expect(screen.getByRole("status")).not.toHaveTextContent("已导出合成报表");
  });
});
