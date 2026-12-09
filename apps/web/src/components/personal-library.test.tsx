import type { PersonalKnowledgeEntry, ReadingRecord } from "@ophth-workbench/shared";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { PersonalEntryDetail } from "./personal-entry-detail";
import { PersonalEntryDialog, PersonalLibrary } from "./personal-library";

const state = vi.hoisted(() => ({
  hydrated: true,
  persistenceStatus: "saved",
  personalEntries: [] as PersonalKnowledgeEntry[],
  readingRecords: [] as ReadingRecord[],
  savePersonalEntry: vi.fn(),
  updateReadingRecord: vi.fn(),
  removePersonalEntry: vi.fn(),
  restorePersonalEntry: vi.fn(),
}));
vi.mock("@/lib/workbench-store", () => ({ useWorkbench: () => state }));

const original: PersonalKnowledgeEntry = {
  id: "synthetic-personal-entry", kind: "case", title: "合成材料", englishTitle: null,
  specialty: "retina", body: "原合成正文", sourceTitle: "合成来源", sourceUrl: null,
  sourceDate: null, accessedAt: "2026-09-12", doi: null, pmid: null,
  createdAt: "2026-09-12T08:00:00.000Z", updatedAt: "2026-09-12T08:00:00.000Z",
};
const onSaved = vi.fn();
const onClose = vi.fn();
function editor() {
  return <PersonalEntryDialog kind="case" entry={original} onSaved={onSaved} onClose={onClose} />;
}

beforeEach(() => {
  state.hydrated = true;
  state.personalEntries = [{ ...original }];
  state.readingRecords = [];
  state.savePersonalEntry.mockReset().mockImplementation((input, id) => ({ ...original, ...input, id }));
  onSaved.mockReset();
  onClose.mockReset();
});
afterEach(cleanup);

it("searches personal material body and source identifiers alongside the title", () => {
  state.personalEntries = [{ ...original, body: "合成正文含特有标记 Synthetic-OCT。", pmid: "123456789" }];
  const view = render(<PersonalLibrary kind="case" query="特有标记 SYNTHETIC-OCT 123456789" />);
  expect(screen.getByRole("heading", { name: original.title })).toBeVisible();
  view.rerender(<PersonalLibrary kind="case" query="特有标记 无匹配" />);
  expect(screen.getByRole("heading", { name: "没有符合筛选的个人材料" })).toBeVisible();
});

it("blocks a stale material form even when the external update has the same timestamp", () => {
  const view = render(editor());
  const title = screen.getByRole("textbox", { name: "中文标题" });
  fireEvent.change(title, { target: { value: "我的标题草稿" } });
  title.focus();
  state.personalEntries = [{ ...original, body: "另一页更新的合成正文", sourceTitle: "另一页更新的来源" }];
  view.rerender(editor());
  expect(title).toHaveValue("我的标题草稿");
  expect(title).toHaveFocus();
  expect(screen.getByRole("textbox", { name: "正文" })).toHaveValue(original.body);
  expect(screen.getByRole("alert")).toHaveTextContent("材料已有更新");
  expect(screen.getByRole("button", { name: "保存修改" })).toBeDisabled();
  fireEvent.submit(title.closest("form")!);
  expect(state.savePersonalEntry).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "载入最新材料" }));
  expect(title).toHaveValue(original.title);
  expect(title).toHaveFocus();
  expect(screen.getByRole("textbox", { name: "正文" })).toHaveValue("另一页更新的合成正文");
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  fireEvent.change(title, { target: { value: "合并后的标题" } });
  fireEvent.click(screen.getByRole("button", { name: "保存修改" }));
  expect(state.savePersonalEntry).toHaveBeenCalledWith(expect.objectContaining({ title: "合并后的标题", body: "另一页更新的合成正文", sourceTitle: "另一页更新的来源" }), original.id);
  expect(onSaved).toHaveBeenCalledOnce();
});

it("requires an explicit choice to save the original draft over an updated material", () => {
  const view = render(editor());
  fireEvent.change(screen.getByRole("textbox", { name: "正文" }), { target: { value: "我的正文草稿" } });
  state.personalEntries = [{ ...original, body: "另一页正文" }];
  view.rerender(editor());
  fireEvent.click(screen.getByRole("button", { name: "使用我的草稿" }));
  expect(screen.getByRole("textbox", { name: "正文" })).toHaveValue("我的正文草稿");
  fireEvent.click(screen.getByRole("button", { name: "保存修改" }));
  expect(state.savePersonalEntry).toHaveBeenCalledWith(expect.objectContaining({ body: "我的正文草稿" }), original.id);
});

it("updates an untouched form from the latest material without reporting a conflict", () => {
  const view = render(editor());
  state.personalEntries = [{ ...original, title: "最新标题", body: "最新正文" }];
  view.rerender(editor());
  expect(screen.getByRole("textbox", { name: "中文标题" })).toHaveValue("最新标题");
  expect(screen.getByRole("textbox", { name: "正文" })).toHaveValue("最新正文");
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it("keeps the editing dialog and draft when another page deletes its material", () => {
  const view = render(<PersonalEntryDetail kind="case" contentId={original.id} />);
  fireEvent.click(screen.getByRole("button", { name: "编辑材料" }));
  const body = screen.getByRole("textbox", { name: "正文" });
  fireEvent.change(body, { target: { value: "删除前未保存的合成草稿" } });
  state.personalEntries = [];
  view.rerender(<PersonalEntryDetail kind="case" contentId={original.id} />);
  expect(screen.getByRole("dialog", { name: "编辑病例材料" })).toBeVisible();
  expect(body).toHaveValue("删除前未保存的合成草稿");
  expect(screen.getByRole("alert")).toHaveTextContent("这份材料已删除");
  expect(screen.getByRole("button", { name: "保存修改" })).toBeDisabled();
  expect(screen.queryByRole("button", { name: "添加材料" })).not.toBeInTheDocument();
  fireEvent.submit(body.closest("form")!);
  expect(state.savePersonalEntry).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "取消" }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "未找到这份材料" })).toBeVisible();
});
