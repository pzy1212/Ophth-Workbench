import {
  caseReports,
  diseaseLessons,
  type ReadingKind,
  type ReadingRecord,
  type ReadingStatus,
} from "@ophth-workbench/shared";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import CasesClient from "./cases-client";
import LearnClient from "../learn/learn-client";

// Explicit fixtures exercise curated-library presentation without publishing them.
vi.mock("@/lib/builtin-knowledge", async () => {
  const fixtures = await import("@ophth-workbench/shared");
  return { caseReports: fixtures.caseReports, diseaseLessons: fixtures.diseaseLessons, sources: fixtures.sources };
});

const localState = vi.hoisted(() => ({ hydrated: true, readingRecords: [] as ReadingRecord[], personalEntries: [] as never[], persistenceStatus: "saved" }));
const daily = vi.hoisted(() => ({ entries: [], run: null, configured: true, phase: "ready", error: null, schedule: null, refresh: async () => true }));

vi.mock("@/lib/workbench-store", () => ({ useWorkbench: () => localState }));
vi.mock("@/components/daily-learning-provider", () => ({ useDailyLearning: () => daily }));
vi.mock("@/lib/use-workbench-date", () => ({ useWorkbenchDate: () => "2026-09-16" }));
// 状态筛选留在“我的材料”；替身原样渲染传入的工具栏。
vi.mock("@/components/personal-library", () => ({
  PersonalLibrary: ({ query, filter, toolbar }: { query: string; filter: string; toolbar?: ReactNode }) => (
    <section aria-label="我的材料" data-query={query} data-filter={filter}>{toolbar}</section>
  ),
}));

/** 打开状态胶囊并选一项（选项后面跟着份数）；等收起动画的回调跑完，胶囊才能再次打开。 */
async function pick(group: string, label: string) {
  const capsule = within(screen.getByRole("group", { name: group }));
  fireEvent.click(capsule.getByRole("button", { name: new RegExp(`^${group}：`) }));
  fireEvent.click(capsule.getByRole("option", { name: new RegExp(`^${label}( |$)`) }));
  await act(async () => {});
}

const libraries = [
  {
    name: "Case",
    Component: CasesClient,
    kind: "case" as const,
    firstId: caseReports[0]!.id,
    secondId: caseReports[1]!.id,
    firstTitle: caseReports[0]!.chineseTitle,
    secondTitle: caseReports[1]!.chineseTitle,
    englishTitle: caseReports[0]!.originalTitle,
    count: caseReports.length,
    searchLabel: "检索病例",
    groupLabel: "阅读状态",
    builtinLabel: /^内置病例/,
    queuedLabel: "未读",
    leadSelector: "#featured-case-heading",
  },
  {
    name: "Learn",
    Component: LearnClient,
    kind: "lesson" as const,
    firstId: diseaseLessons[0]!.id,
    secondId: diseaseLessons[1]!.id,
    firstTitle: diseaseLessons[0]!.chineseName,
    secondTitle: diseaseLessons[1]!.chineseName,
    englishTitle: diseaseLessons[0]!.englishName,
    count: diseaseLessons.length,
    searchLabel: "检索疾病",
    groupLabel: "学习状态",
    builtinLabel: /^内置课程/,
    queuedLabel: "待学习",
    leadSelector: "#current-lesson-title",
  },
];

function readingRecord(kind: ReadingKind, contentId: string, status: ReadingStatus, bookmarked = false): ReadingRecord {
  return {
    id: `${kind}:${contentId}`,
    kind,
    contentId,
    status,
    bookmarked,
    note: null,
    startedAt: status === "queued" ? null : "2026-09-12T08:00:00.000Z",
    completedAt: status === "completed" ? "2026-09-12T08:15:00.000Z" : null,
    updatedAt: "2026-09-12T08:15:00.000Z",
    quizAnswers: {},
  };
}

beforeEach(() => {
  localState.hydrated = true;
  localState.readingRecords = [];
});

afterEach(cleanup);

describe.each(libraries)("$name personal library state", (library) => {
  it("treats every untracked item as queued and includes the featured item in filtered results", async () => {
    render(<library.Component />);
    await pick(library.groupLabel, "进行中");
    expect(screen.getByRole("heading", { name: /没有符合筛选的内置/ })).toBeInTheDocument();

    await pick(library.groupLabel, library.queuedLabel);
    const builtin = within(screen.getByRole("region", { name: library.builtinLabel }));
    expect(builtin.getAllByRole("article")).toHaveLength(library.count);
    expect(builtin.getByRole("heading", { name: library.firstTitle })).toBeInTheDocument();

    fireEvent.change(screen.getByRole("searchbox", { name: library.searchLabel }), { target: { value: library.englishTitle.toUpperCase() } });
    expect(builtin.getAllByRole("article")).toHaveLength(1);
    expect(builtin.getByRole("heading", { name: library.firstTitle })).toBeInTheDocument();
  });

  it("prioritizes personal progress, then unread items, then completed content", () => {
    localState.readingRecords = [
      readingRecord(library.kind, library.firstId, "completed"),
      readingRecord(library.kind, library.secondId, "in-progress"),
    ];
    const view = render(<library.Component />);
    expect(view.container.querySelector(library.leadSelector)).toHaveTextContent(library.secondTitle);

    localState.readingRecords = [readingRecord(library.kind, library.firstId, "completed")];
    view.rerender(<library.Component />);
    expect(view.container.querySelector(library.leadSelector)).toHaveTextContent(library.secondTitle);

    localState.readingRecords = [
      readingRecord(library.kind, library.firstId, "completed"),
      readingRecord(library.kind, library.secondId, "completed"),
    ];
    view.rerender(<library.Component />);
    expect(view.container.querySelector(library.leadSelector)).toHaveTextContent(library.firstTitle);
  });

  it("combines bookmark and search filters while keeping personal materials reachable and resetting both filters", async () => {
    localState.readingRecords = [readingRecord(library.kind, library.firstId, "queued", true)];
    render(<library.Component />);
    await pick(library.groupLabel, "收藏");
    const builtin = within(screen.getByRole("region", { name: library.builtinLabel }));
    expect(builtin.getAllByRole("article")).toHaveLength(1);
    expect(builtin.getByRole("heading", { name: library.firstTitle })).toBeInTheDocument();

    const search = screen.getByRole("searchbox", { name: library.searchLabel });
    fireEvent.change(search, { target: { value: "synthetic unmatched materials" } });
    expect(screen.getByRole("heading", { name: /没有符合筛选的内置/ })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "我的材料" })).toHaveAttribute("data-query", "synthetic unmatched materials");
    expect(screen.getByRole("region", { name: "我的材料" })).toHaveAttribute("data-filter", "bookmarked");

    fireEvent.click(screen.getByRole("button", { name: "清空关键词" }));
    expect(search).toHaveValue("");
    expect(search).toHaveFocus();
    expect(screen.getByRole("region", { name: "我的材料" })).toHaveAttribute("data-filter", "bookmarked");

    fireEvent.click(screen.getByRole("button", { name: "清空筛选" }));
    expect(search).toHaveValue("");
    const capsule = within(screen.getByRole("group", { name: library.groupLabel }));
    expect(capsule.getByRole("button", { name: new RegExp(`^${library.groupLabel}：全部 `) })).toHaveAttribute("aria-expanded", "false");
    expect(capsule.getByRole("option", { name: /^全部( |$)/, hidden: true })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("region", { name: "我的材料" })).toHaveAttribute("data-filter", "all");
  });

  it("waits for local hydration before showing a reading recommendation or status", () => {
    localState.hydrated = false;
    const view = render(<library.Component />);
    expect(screen.queryByRole("searchbox", { name: library.searchLabel })).not.toBeInTheDocument();
    expect(screen.queryByRole("group", { name: library.groupLabel })).not.toBeInTheDocument();
    expect(view.container.querySelector(library.leadSelector)).toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent(/正在读取本地/);

    localState.hydrated = true;
    localState.readingRecords = [readingRecord(library.kind, library.secondId, "in-progress")];
    view.rerender(<library.Component />);
    expect(view.container.querySelector(library.leadSelector)).toHaveTextContent(library.secondTitle);
    expect(screen.getByRole("searchbox", { name: library.searchLabel })).toBeEnabled();
  });
});
