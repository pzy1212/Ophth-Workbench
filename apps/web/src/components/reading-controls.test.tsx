import type { ReadingRecord } from "@ophth-workbench/shared";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { ReadingControls } from "./reading-controls";

const state = vi.hoisted(() => ({
  hydrated: true,
  persistenceStatus: "saved",
  readingRecords: [] as ReadingRecord[],
  updateReadingRecord: vi.fn(),
}));

vi.mock("@/lib/workbench-store", () => ({ useWorkbench: () => state }));

function readingRecord(note: string | null): ReadingRecord {
  return {
    id: "reading-case-synthetic",
    kind: "case",
    contentId: "case-synthetic",
    status: "in-progress",
    bookmarked: false,
    note,
    quizAnswers: {},
    startedAt: "2026-09-12T04:00:00.000Z",
    completedAt: null,
    updatedAt: "2026-09-12T04:00:00.000Z",
  };
}

beforeEach(() => {
  state.hydrated = true;
  state.persistenceStatus = "saved";
  state.readingRecords = [];
  state.updateReadingRecord.mockReset().mockReturnValue(true);
});

afterEach(cleanup);

it("includes the supplied daily title with progress, bookmarks and notes", () => {
  const contentId = "daily-case-2026-09-12-abcdef123456";
  const contentTitle = "合成每日病例";
  render(<ReadingControls kind="case" contentId={contentId} contentTitle={contentTitle} />);
  fireEvent.click(screen.getByRole("button", { name: "开始阅读" }));
  expect(state.updateReadingRecord).toHaveBeenLastCalledWith("case", contentId, { status: "in-progress", contentTitle });
  fireEvent.click(screen.getByRole("button", { name: "收藏" }));
  expect(state.updateReadingRecord).toHaveBeenLastCalledWith("case", contentId, { bookmarked: true, contentTitle });
  fireEvent.click(screen.getByRole("button", { name: "添加笔记" }));
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "合成笔记" } });
  fireEvent.click(screen.getByRole("button", { name: "保存笔记" }));
  expect(state.updateReadingRecord).toHaveBeenLastCalledWith("case", contentId, { note: "合成笔记", contentTitle });
});

it("disables progress, bookmark and note writes until hydration", () => {
  state.hydrated = false;
  render(<ReadingControls kind="case" contentId="case-synthetic" />);
  for (const button of screen.getAllByRole("button")) expect(button).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "开始阅读" }));
  expect(state.updateReadingRecord).not.toHaveBeenCalled();
});

it("marks reading complete and reopens it without touching notes or quiz answers", () => {
  state.readingRecords = [readingRecord("合成阅读笔记")];
  const { rerender } = render(<ReadingControls kind="case" contentId="case-synthetic" />);
  fireEvent.click(screen.getByRole("button", { name: "标记完成" }));
  expect(state.updateReadingRecord).toHaveBeenLastCalledWith("case", "case-synthetic", { status: "completed" });
  state.readingRecords = [{ ...readingRecord("合成阅读笔记"), status: "completed", completedAt: "2026-09-12T05:00:00.000Z" }];
  rerender(<ReadingControls kind="case" contentId="case-synthetic" />);
  fireEvent.click(screen.getByRole("button", { name: "重新打开" }));
  expect(state.updateReadingRecord).toHaveBeenLastCalledWith("case", "case-synthetic", { status: "in-progress" });
});

it("preserves a draft through external note changes until the latest note is explicitly loaded", () => {
  state.readingRecords = [readingRecord("原笔记")];
  const { rerender } = render(<ReadingControls kind="case" contentId="case-synthetic" />);
  fireEvent.click(screen.getByRole("button", { name: "编辑笔记" }));
  fireEvent.change(screen.getByRole("textbox", { name: "个人笔记" }), { target: { value: "未保存草稿" } });

  state.readingRecords = [readingRecord("导入的合成笔记")];
  rerender(<ReadingControls kind="case" contentId="case-synthetic" />);
  expect(screen.getByRole("textbox")).toHaveValue("未保存草稿");
  expect(screen.getByRole("textbox")).toHaveFocus();
  expect(screen.getByRole("alert")).toHaveTextContent("笔记已有更新");
  expect(screen.getByRole("button", { name: "保存笔记" })).toBeDisabled();
  fireEvent.submit(screen.getByRole("textbox").closest("form")!);
  expect(state.updateReadingRecord).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "载入最新笔记" }));
  expect(screen.getByRole("textbox")).toHaveValue("导入的合成笔记");
  expect(screen.getByRole("textbox")).toHaveFocus();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();

  rerender(<ReadingControls kind="lesson" contentId="lesson-synthetic" />);
  expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "添加笔记" }));
  expect(screen.getByRole("textbox")).toHaveValue("");
  expect(state.updateReadingRecord).not.toHaveBeenCalled();
});

it("requires a fresh choice after each external change before saving a retained note draft", () => {
  state.readingRecords = [readingRecord("原笔记")];
  const view = render(<ReadingControls kind="case" contentId="case-synthetic" />);
  fireEvent.click(screen.getByRole("button", { name: "编辑笔记" }));
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "我的草稿" } });
  state.readingRecords = [readingRecord("另一页第一次更新")];
  view.rerender(<ReadingControls kind="case" contentId="case-synthetic" />);
  fireEvent.click(screen.getByRole("button", { name: "使用我的草稿" }));
  expect(screen.getByRole("button", { name: "保存笔记" })).toBeEnabled();
  expect(screen.getByRole("textbox")).toHaveValue("我的草稿");
  state.readingRecords = [readingRecord("另一页第二次更新")];
  view.rerender(<ReadingControls kind="case" contentId="case-synthetic" />);
  expect(screen.getByRole("button", { name: "保存笔记" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "使用我的草稿" }));
  fireEvent.click(screen.getByRole("button", { name: "保存笔记" }));
  expect(state.updateReadingRecord).toHaveBeenLastCalledWith("case", "case-synthetic", { note: "我的草稿" });
});

it("follows external notes while the editor has no changes", () => {
  state.readingRecords = [readingRecord("原笔记")];
  const view = render(<ReadingControls kind="case" contentId="case-synthetic" />);
  fireEvent.click(screen.getByRole("button", { name: "编辑笔记" }));
  state.readingRecords = [readingRecord("最新笔记")];
  view.rerender(<ReadingControls kind="case" contentId="case-synthetic" />);
  expect(screen.getByRole("textbox")).toHaveValue("最新笔记");
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "取消" }));
  expect(screen.getByText("最新笔记")).toBeVisible();
});

it("cancels a draft and reports memory-only note updates without claiming persistence", () => {
  state.persistenceStatus = "memory-only";
  state.readingRecords = [readingRecord("保留的合成笔记")];
  render(<ReadingControls kind="case" contentId="case-synthetic" />);
  fireEvent.click(screen.getByRole("button", { name: "编辑笔记" }));
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "取消的草稿" } });
  fireEvent.click(screen.getByRole("button", { name: "取消" }));
  expect(state.updateReadingRecord).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "编辑笔记" }));
  expect(screen.getByRole("textbox")).toHaveValue("保留的合成笔记");
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "  更新的合成笔记  " } });
  fireEvent.click(screen.getByRole("button", { name: "保存笔记" }));
  expect(state.updateReadingRecord).toHaveBeenLastCalledWith("case", "case-synthetic", { note: "更新的合成笔记" });
  expect(screen.getByRole("status")).toHaveTextContent("笔记已更新；修改仅保留在当前页面，尚未写入浏览器。");
  expect(screen.getByRole("status")).not.toHaveTextContent("已保存");
});

it("preserves an unsaved note while updating an unrelated bookmark", () => {
  const { rerender } = render(<ReadingControls kind="case" contentId="case-synthetic" />);
  fireEvent.click(screen.getByRole("button", { name: "添加笔记" }));
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "正在整理的合成笔记" } });
  fireEvent.click(screen.getByRole("button", { name: "收藏" }));
  state.readingRecords = [{ ...readingRecord(null), bookmarked: true }];
  rerender(<ReadingControls kind="case" contentId="case-synthetic" />);
  expect(screen.getByRole("textbox")).toHaveValue("正在整理的合成笔记");
});

it("moves focus into the editor and restores it after cancel or a saved-note remount", () => {
  state.readingRecords = [readingRecord("已有的合成笔记")];
  state.updateReadingRecord.mockImplementation((_kind, _id, patch) => {
    state.readingRecords = [readingRecord(patch.note)];
    return true;
  });
  render(<ReadingControls kind="case" contentId="case-synthetic" />);
  fireEvent.click(screen.getByRole("button", { name: "编辑笔记" }));
  expect(screen.getByRole("textbox")).toHaveFocus();
  fireEvent.click(screen.getByRole("button", { name: "取消" }));
  expect(screen.getByRole("button", { name: "编辑笔记" })).toHaveFocus();

  fireEvent.click(screen.getByRole("button", { name: "编辑笔记" }));
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "新保存的合成笔记" } });
  fireEvent.click(screen.getByRole("button", { name: "保存笔记" }));
  expect(screen.getByText("新保存的合成笔记")).toBeVisible();
  expect(screen.getByRole("button", { name: "编辑笔记" })).toHaveFocus();
});

it("keeps a rejected note open for retry", () => {
  state.updateReadingRecord.mockReturnValue(false);
  render(<ReadingControls kind="case" contentId="case-synthetic" />);
  fireEvent.click(screen.getByRole("button", { name: "添加笔记" }));
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "合成笔记草稿" } });
  fireEvent.click(screen.getByRole("button", { name: "保存笔记" }));
  expect(screen.getByRole("alert")).toHaveTextContent("笔记未能保存，请重试。");
  expect(screen.getByRole("textbox")).toHaveValue("合成笔记草稿");
});
