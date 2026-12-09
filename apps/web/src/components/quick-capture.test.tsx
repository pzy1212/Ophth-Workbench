import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { QuickCapture } from "@/components/quick-capture";
import { ToastProvider } from "@/components/spectrum/toasts";
import { useWorkbench, WorkbenchProvider } from "@/lib/workbench-store";

type InboxSnapshotItem = {
  content: string;
  kind: string;
  status: string;
};

function InboxSnapshot() {
  const { inboxItems } = useWorkbench();
  return (
    <output data-testid="inbox-snapshot">
      {JSON.stringify(
        inboxItems.map(({ content, kind, status }) => ({ content, kind, status })),
      )}
    </output>
  );
}

function CaptureHarness({ initiallyOpen = true }: { initiallyOpen?: boolean }) {
  const [open, setOpen] = useState(initiallyOpen);

  return (
    <WorkbenchProvider>
      <ToastProvider>
        <button type="button" onClick={() => setOpen(true)}>
          打开快速记录
        </button>
        <QuickCapture open={open} onOpenChange={setOpen} />
        <InboxSnapshot />
      </ToastProvider>
    </WorkbenchProvider>
  );
}

function readInboxSnapshot() {
  return JSON.parse(screen.getByTestId("inbox-snapshot").textContent ?? "[]") as InboxSnapshotItem[];
}

beforeEach(() => {
  window.localStorage.clear();
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    callback(0);
    return 1;
  });
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

describe("QuickCapture", () => {
  it("trims content and stores the selected Inbox kind", async () => {
    render(<CaptureHarness />);
    const initialCount = readInboxSnapshot().length;

    expect(screen.getByRole("radio", { name: "待办" })).toBeChecked();
    fireEvent.click(screen.getByRole("radio", { name: "论文想法" }));
    fireEvent.change(screen.getByRole("textbox", { name: "内容" }), {
      target: { value: "   比较两种 OCTA 分割规则   " },
    });
    fireEvent.click(screen.getByRole("button", { name: "保存到 Inbox" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(readInboxSnapshot()).toHaveLength(initialCount + 1));
    expect(readInboxSnapshot()[0]).toEqual({
      content: "比较两种 OCTA 分割规则",
      kind: "paper-idea",
      status: "unprocessed",
    });
    // 结果出现在外壳的提示条（live region）里；测试里的 <output> 也是 status，所以按文字找。
    expect(screen.getByText("已保存到 Inbox").closest(".toasts")).toHaveAttribute("role", "status");
  });

  it("keeps the dialog open and rejects an empty trimmed submission", () => {
    render(<CaptureHarness />);
    const initialCount = readInboxSnapshot().length;
    const content = screen.getByRole("textbox", { name: "内容" });

    fireEvent.change(content, { target: { value: "   \n  " } });
    fireEvent.click(screen.getByRole("button", { name: "保存到 Inbox" }));

    expect(screen.getByRole("dialog", { name: "快速记录" })).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("请先写下一条值得保留的内容。");
    expect(content).toHaveAttribute("aria-invalid", "true");
    expect(readInboxSnapshot()).toHaveLength(initialCount);
  });

  it("focuses the content field and closes with Escape, restoring trigger focus", async () => {
    render(<CaptureHarness initiallyOpen={false} />);
    const trigger = screen.getByRole("button", { name: "打开快速记录" });

    trigger.focus();
    fireEvent.click(trigger);

    const content = await screen.findByRole("textbox", { name: "内容" });
    await waitFor(() => expect(content).toHaveFocus());

    fireEvent.keyDown(document, { key: "Escape" });

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(trigger).toHaveFocus();
  });
});
