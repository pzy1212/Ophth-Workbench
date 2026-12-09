import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { caseReports, diseaseLessons, type ReadingRecord } from "@ophth-workbench/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/components/spectrum/toasts";

import ReviewPage from "./page";
import { downloadReviewText } from "./review-download";

vi.mock("./review-download", () => ({ downloadReviewText: vi.fn() }));

const { storeState } = vi.hoisted(() => ({
  storeState: { hydrated: false, readingRecords: [] as ReadingRecord[], personalEntries: [] as { id: string; kind: "case" | "lesson"; title: string; updatedAt: string }[] },
}));

vi.mock("@/lib/workbench-store", () => ({
  useWorkbench: () => ({
    hydrated: storeState.hydrated,
    persistenceStatus: "saved",
    reminders: [],
    wardEncounters: [],
    inboxItems: [],
    calendarEvents: [],
    readingRecords: storeState.readingRecords,
    personalEntries: storeState.personalEntries,
    projects: [{
      id: "synthetic-review-project",
      shortCode: "SYNTHETIC",
      name: "合成科研项目",
      nextAction: "整理合成研究资料",
      status: "idea",
      blocker: null,
    }],
  }),
}));

beforeEach(() => {
  storeState.hydrated = false;
  storeState.readingRecords = [];
  storeState.personalEntries = [];
  vi.mocked(downloadReviewText).mockReset();
});

afterEach(() => { cleanup(); vi.useRealTimers(); });

const page = <ToastProvider><ReviewPage /></ToastProvider>;

describe("ReviewPage", () => {
  it("links portable daily records by their saved title without a server catalog", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-12T10:00:00+08:00"));
    storeState.hydrated = true;
    const contentId = "daily-case-2026-09-12-abcdef123456";
    storeState.readingRecords = [{
      id: `case:${contentId}`, kind: "case", contentId, contentTitle: "合成每日病例", status: "completed", bookmarked: false,
      note: null, quizAnswers: {}, startedAt: "2026-09-12T00:00:00Z", completedAt: "2026-09-12T01:00:00Z", updatedAt: "2026-09-12T01:00:00Z",
    }];
    render(page);
    expect(screen.getByRole("link", { name: "合成每日病例" })).toHaveAttribute("href", `/cases/daily/${contentId}`);
  });

  it("withholds seed summaries until the local store has hydrated", () => {
    // 不套提示条提供者：页面里唯一的状态区域就是“正在读取”。
    const { rerender } = render(<ReviewPage />);

    expect(screen.getByRole("heading", { name: "回顾", level: 1 })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("正在读取本周回顾");
    expect(screen.queryByRole("region", { name: "本周摘要" })).not.toBeInTheDocument();
    expect(screen.queryByText("合成科研项目")).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "下周三件事" })).not.toBeInTheDocument();

    storeState.hydrated = true;
    rerender(<ReviewPage />);

    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(screen.getByRole("region", { name: "本周摘要" })).toBeInTheDocument();
    expect(screen.getByText("合成科研项目")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "下周三件事" })).toBeInTheDocument();
  });

  it("counts only actual completions in the Shanghai seven-day window", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-12T10:00:00+08:00"));
    storeState.hydrated = true;
    const base = { status: "completed", bookmarked: false, note: null, startedAt: "2026-09-01T00:00:00Z", updatedAt: "2026-09-12T00:00:00Z", quizAnswers: {} } as const;
    storeState.readingRecords = [
      { ...base, id: "synthetic-week-case", kind: "case", contentId: caseReports[0]!.id, completedAt: "2026-09-05T16:30:00Z" },
      { ...base, id: "synthetic-old-lesson", kind: "lesson", contentId: diseaseLessons[0]!.id, completedAt: "2026-09-05T15:59:00Z" },
      { ...base, id: "synthetic-future-lesson", kind: "lesson", contentId: diseaseLessons[1]!.id, completedAt: "2026-09-13T08:00:00+08:00" },
    ];
    render(page);
    // 统计卡的数字由滚动数字组件显示，读屏读到的是 .vh 里的完整数值。
    const values = screen.getByRole("region", { name: "本周摘要" }).querySelectorAll(".kpi .v .vh");
    expect([...values].map((item) => item.textContent)).toEqual(["0", "1", "0", "0"]);
    expect(screen.getByRole("link", { name: caseReports[0]!.chineseTitle })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: diseaseLessons[0]!.chineseName })).not.toBeInTheDocument();
  });

  it("moves the full seven-day window, rejects future dates and returns to today", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-12T10:00:00+08:00"));
    storeState.hydrated = true;
    render(page);
    const range = within(screen.getByRole("group", { name: "回顾范围" }));
    const date = screen.getByLabelText("回顾截至日期");
    expect(date).toHaveValue("2026-09-12");
    expect(range.getByRole("button", { name: "后七天" })).toBeDisabled();
    fireEvent.click(range.getByRole("button", { name: "前七天" }));
    expect(date).toHaveValue("2026-09-05");
    expect(range.getByRole("button", { name: /^回顾范围：回顾 8\/30 – 9\/5 · 7 天$/ })).toBeVisible();
    expect(screen.getByText("历史回顾 2026-08-30 至 2026-09-05，含截至日期，共 7 天")).toBeInTheDocument();
    fireEvent.click(range.getByRole("button", { name: /^回顾范围：/ }));
    fireEvent.change(date, { target: { value: "2026-09-13" } });
    expect(screen.getByRole("alert")).toHaveTextContent("不晚于今天");
    expect(date).toHaveValue("2026-09-05");
    fireEvent.click(range.getByRole("option", { name: /^截至今天 / }));
    await act(async () => {});
    expect(date).toHaveValue("2026-09-12");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("keeps export failures retryable and exports the selected dates", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-12T10:00:00+08:00"));
    storeState.hydrated = true;
    vi.mocked(downloadReviewText).mockImplementationOnce(() => { throw new Error("synthetic download failure"); });
    render(page);
    fireEvent.click(within(screen.getByRole("group", { name: "回顾范围" })).getByRole("button", { name: "前七天" }));
    fireEvent.click(screen.getByRole("button", { name: "导出回顾" }));
    expect(screen.getByRole("alert")).toHaveTextContent("回顾文件未能导出，请重试。");
    fireEvent.click(screen.getByRole("button", { name: "导出回顾" }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("已生成 2026-08-30 至 2026-09-05 的回顾文件");
    expect(downloadReviewText).toHaveBeenLastCalledWith(expect.stringContaining("当前状态"), "ophth-review-2026-08-30-to-2026-09-05.txt");
  });

  it("recommends real incomplete personal lessons in next-week focus instead of static seed lessons", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-12T10:00:00+08:00"));
    storeState.hydrated = true;
    storeState.personalEntries = [
      { id: "lesson-synthetic-personal-1", kind: "lesson", title: "合成个人青光眼笔记", updatedAt: "2026-09-11T08:00:00.000Z" },
    ];
    render(page);
    const focus = screen.getByRole("region", { name: "下周三件事" });
    expect(within(focus).getByRole("link", { name: "继续学习「合成个人青光眼笔记」" })).toHaveAttribute("href", "/learn/notes/lesson-synthetic-personal-1");
    expect(within(focus).queryByText(new RegExp(diseaseLessons[0]!.chineseName))).not.toBeInTheDocument();
  });
});
