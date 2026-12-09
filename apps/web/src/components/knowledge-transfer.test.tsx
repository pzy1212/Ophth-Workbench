import type { PersonalKnowledgeEntry, ReadingRecord } from "@ophth-workbench/shared";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { downloadJsonText } from "@/lib/json-download";
import { createKnowledgePackage, KNOWLEDGE_PACKAGE_MAX_BYTES } from "@/lib/knowledge-package";

import { KnowledgeTransfer } from "./knowledge-transfer";

const state = vi.hoisted(() => ({
  hydrated: true,
  persistenceStatus: "saved",
  personalEntries: [] as PersonalKnowledgeEntry[],
  readingRecords: [] as ReadingRecord[],
  importPersonalLibrary: vi.fn(),
}));
vi.mock("@/lib/workbench-store", () => ({ useWorkbench: () => state }));
vi.mock("@/lib/json-download", () => ({ downloadJsonText: vi.fn() }));

const timestamp = "2026-09-12T08:00:00.000Z";
function entry(id: string, kind: "case" | "lesson" = "case"): PersonalKnowledgeEntry {
  return {
    id, kind, title: `合成材料 ${id}`, englishTitle: null, specialty: "retina", body: "合成正文",
    sourceTitle: "合成来源", sourceUrl: null, sourceDate: null, accessedAt: "2026-09-12",
    doi: null, pmid: null, createdAt: timestamp, updatedAt: timestamp,
  };
}

class ControlledReader {
  static instances: ControlledReader[] = [];
  result: string | null = null;
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  readAsText = vi.fn();
  abort = vi.fn();
  constructor() { ControlledReader.instances.push(this); }
  resolve(value: unknown) {
    this.result = JSON.stringify(value);
    act(() => this.onload?.());
  }
}

function chooseFile(file = new File(["synthetic"], "synthetic-content-package.json", { type: "application/json" })) {
  fireEvent.change(screen.getByLabelText("选择个人材料 JSON 内容包"), { target: { files: [file] } });
  return ControlledReader.instances.at(-1)!;
}

function openLibrary() {
  render(<KnowledgeTransfer kind="case" />);
  const trigger = screen.getByRole("button", { name: "导入 / 导出材料" });
  trigger.focus();
  fireEvent.click(trigger);
  return trigger;
}

beforeEach(() => {
  state.hydrated = true;
  state.persistenceStatus = "saved";
  state.personalEntries = [];
  state.readingRecords = [];
  state.importPersonalLibrary.mockReset();
  vi.mocked(downloadJsonText).mockReset();
  ControlledReader.instances = [];
  vi.stubGlobal("FileReader", ControlledReader);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it("disables transfer before hydration and prevents empty library exports", () => {
  state.hydrated = false;
  const view = render(<KnowledgeTransfer kind="case" />);
  expect(screen.getByRole("button")).toBeDisabled();
  state.hydrated = true;
  view.rerender(<KnowledgeTransfer kind="case" />);
  fireEvent.click(screen.getByRole("button"));
  fireEvent.click(screen.getByRole("button", { name: "导出材料" }));
  expect(screen.getByRole("button", { name: "导出内容包" })).toBeDisabled();
});

it("exports current kind only, excludes reading on request and reports download errors", () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-09-12T16:01:00.000Z"));
  const personalCase = entry("synthetic-case");
  state.personalEntries = [personalCase, entry("synthetic-lesson", "lesson")];
  state.readingRecords = [{ id: "synthetic-reading", kind: "case", contentId: personalCase.id, status: "queued",
    bookmarked: true, note: "合成笔记", startedAt: null, completedAt: null, updatedAt: timestamp, quizAnswers: {} }];
  openLibrary();
  fireEvent.click(screen.getByRole("button", { name: "导出材料" }));
  fireEvent.click(screen.getByRole("button", { name: "导出内容包" }));
  const exported = JSON.parse(vi.mocked(downloadJsonText).mock.calls[0]![0]);
  expect(exported.personalEntries).toEqual([personalCase]);
  expect(exported.readingRecords).toEqual(state.readingRecords);
  expect(vi.mocked(downloadJsonText).mock.calls[0]![1]).toBe("ophth-personal-case-2026-09-13.json");
  fireEvent.click(screen.getByRole("checkbox", { name: "包含收藏、笔记与阅读进度" }));
  fireEvent.click(screen.getByRole("button", { name: "导出内容包" }));
  expect(JSON.parse(vi.mocked(downloadJsonText).mock.calls[1]![0]).readingRecords).toEqual([]);
  vi.mocked(downloadJsonText).mockImplementation(() => { throw new Error("synthetic download failure"); });
  fireEvent.click(screen.getByRole("button", { name: "导出内容包" }));
  expect(screen.getByRole("alert")).toHaveTextContent("没有导出成功");
  expect(screen.queryByRole("status")).not.toBeInTheDocument();
});

it("rejects oversized files before reading and never echoes invalid raw content", () => {
  openLibrary();
  const oversized = new File(["synthetic"], "synthetic-oversized.json");
  Object.defineProperty(oversized, "size", { value: KNOWLEDGE_PACKAGE_MAX_BYTES + 1 });
  chooseFile(oversized);
  expect(ControlledReader.instances).toHaveLength(0);
  expect(screen.getByRole("alert")).toHaveTextContent("超过 10 MB");
  chooseFile().resolve({ secret: "SYNTHETIC-INVALID-BODY" });
  expect(screen.getByRole("alert")).toHaveTextContent("不是有效的个人材料内容包");
  expect(screen.queryByText("SYNTHETIC-INVALID-BODY")).not.toBeInTheDocument();
  expect(state.importPersonalLibrary).not.toHaveBeenCalled();
});

it("ignores obsolete file callbacks after replacement, mode change, cancellation and close", async () => {
  const trigger = openLibrary();
  const oldReader = chooseFile();
  const latestReader = chooseFile();
  expect(oldReader.abort).toHaveBeenCalledOnce();
  oldReader.resolve(createKnowledgePackage([entry("synthetic-old")], []));
  expect(screen.queryByRole("region", { name: "内容包导入预览" })).not.toBeInTheDocument();
  latestReader.resolve(createKnowledgePackage([entry("synthetic-current")], []));
  expect(screen.getByRole("region", { name: "内容包导入预览" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "取消预览" }));
  expect(screen.queryByRole("region", { name: "内容包导入预览" })).not.toBeInTheDocument();
  const cancelled = chooseFile();
  fireEvent.click(screen.getByRole("button", { name: "取消读取" }));
  cancelled.resolve(createKnowledgePackage([entry("synthetic-cancelled")], []));
  expect(screen.queryByRole("region", { name: "内容包导入预览" })).not.toBeInTheDocument();
  const switched = chooseFile();
  fireEvent.click(screen.getByRole("button", { name: "导出材料" }));
  switched.resolve(createKnowledgePackage([entry("synthetic-switched")], []));
  fireEvent.click(screen.getByRole("button", { name: "导入材料" }));
  expect(screen.queryByRole("region", { name: "内容包导入预览" })).not.toBeInTheDocument();
  const closed = chooseFile();
  fireEvent.keyDown(document, { key: "Escape" });
  expect(closed.abort).toHaveBeenCalledOnce();
  closed.resolve(createKnowledgePackage([entry("synthetic-closed")], []));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  await waitFor(() => expect(trigger).toHaveFocus());
  expect(state.importPersonalLibrary).not.toHaveBeenCalled();
});

it("retains a valid preview after read failure recovery and failed saves, then lists only actual additions", async () => {
  openLibrary();
  const unreadable = chooseFile();
  act(() => unreadable.onerror?.());
  expect(screen.getByRole("alert")).toHaveTextContent("无法读取这个文件");
  const first = entry("synthetic-first");
  const second = entry("synthetic-second", "lesson");
  chooseFile().resolve(createKnowledgePackage([first, second], []));
  state.importPersonalLibrary.mockReturnValueOnce({ ok: false, reason: "storage" });
  fireEvent.click(screen.getByRole("button", { name: "确认合并导入" }));
  expect(screen.getByRole("alert")).toHaveTextContent("现有材料保持不变");
  expect(screen.getByRole("region", { name: "内容包导入预览" })).toBeVisible();
  state.importPersonalLibrary.mockImplementationOnce(() => {
    state.personalEntries = [second];
    return { ok: true, added: 1, skipped: 1, addedIds: [second.id] };
  });
  fireEvent.click(screen.getByRole("button", { name: "确认合并导入" }));
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(screen.getByRole("status")).toHaveTextContent("已新增 1 篇材料");
  const links = within(screen.getByRole("list", { name: "本次新增材料" })).getAllByRole("link");
  expect(links).toHaveLength(1);
  expect(links[0]).toHaveAttribute("href", `/learn/notes/${second.id}`);
  await waitFor(() => expect(screen.getByRole("heading", { name: "内容包已导入" })).toHaveFocus());
});

it.each([
  { reason: "recovery-needed", message: "本地快照需要先恢复" },
  { reason: "conflict", message: "另一标签页已保存不同版本，材料尚未导入" },
])("disables an all-existing import and directs $reason snapshots to Settings", ({ reason, message }) => {
  const existing = entry("synthetic-existing");
  state.personalEntries = [existing];
  openLibrary();
  chooseFile().resolve(createKnowledgePackage([existing], []));
  expect(screen.getByRole("button", { name: "确认合并导入" })).toBeDisabled();
  expect(state.importPersonalLibrary).not.toHaveBeenCalled();
  chooseFile().resolve(createKnowledgePackage([entry("synthetic-new")], []));
  state.importPersonalLibrary.mockReturnValueOnce({ ok: false, reason });
  fireEvent.click(screen.getByRole("button", { name: "确认合并导入" }));
  expect(screen.getByRole("alert")).toHaveTextContent(message);
  expect(screen.getByRole("link", { name: "前往设置处理本地快照" })).toHaveAttribute("href", "/settings");
});
