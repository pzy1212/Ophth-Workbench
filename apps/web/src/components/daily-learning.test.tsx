import { isDailyLearningEntry, type DailyLearningEntry, type DailyLearningKind, type ReadingRecord } from "@ophth-workbench/shared";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { useDailyLearning } from "@/components/daily-learning-provider";
import type { useSync } from "@/components/sync-provider";

import { CaseReader } from "./case-reader";
import { DailyLearningCard } from "./daily-learning-card";
import { DailyLearningDetail } from "./daily-learning-detail";
import { DailyLearningLibrary } from "./daily-learning-library";

const mocks = vi.hoisted(() => ({ daily: vi.fn(), sync: vi.fn(), workbench: vi.fn(), date: vi.fn(), searchParams: vi.fn() }));
vi.mock("@/components/daily-learning-provider", () => ({ useDailyLearning: mocks.daily }));
vi.mock("@/components/sync-provider", () => ({ useSync: mocks.sync }));
vi.mock("@/lib/workbench-store", () => ({ useWorkbench: mocks.workbench }));
vi.mock("@/lib/use-workbench-date", () => ({ useWorkbenchDate: mocks.date }));
vi.mock("next/navigation", () => ({ useSearchParams: mocks.searchParams }));

let daily: ReturnType<typeof useDailyLearning>;
let sync: ReturnType<typeof useSync>;
let fetcher: ReturnType<typeof vi.fn<typeof fetch>>;
let workbench: { hydrated: boolean; persistenceStatus: string; readingRecords: ReadingRecord[]; updateReadingRecord: ReturnType<typeof vi.fn> };

function entry(kind: DailyLearningKind = "case", date = "2026-09-16", suffix = "abcdef123456"): DailyLearningEntry {
  const id = `daily-${kind}-${date}-${suffix}`;
  return {
    id, kind, date, title: `合成每日${kind === "case" ? "病例" : "疾病"} ${suffix}`, englishTitle: "Synthetic daily learning fixture",
    specialty: "retina", summary: "合成测试摘要。", vocabulary: kind === "case" ? Array.from({ length: 5 }, (_, index) => ({ term: `synthetic term ${index}`, meaningZh: `合成词汇 ${index}` })) : [],
    topicKey: "synthetic-topic", summaryEvidenceIds: ["synthetic-evidence"],
    sections: Array.from({ length: 8 }, (_, index) => ({ key: `synthetic-section-${index}`, title: `合成章节 ${index + 1}`, items: [{ text: `合成学习内容 ${index + 1}`, evidenceIds: ["synthetic-evidence"] }] })),
    sources: Array.from({ length: kind === "case" ? 1 : 2 }, (_, index) => ({ id: `synthetic-source-${index}`, title: `Synthetic source ${index + 1}`, url: `https://example.com/synthetic-source-${index}`, doi: null, pmid: null, pmcid: null, publicationDate: null, accessedAt: date, license: "Synthetic fixture license" })),
    evidence: [{ id: "synthetic-evidence", sourceId: "synthetic-source-0", locator: "Synthetic paragraph 1", quote: "Synthetic evidence quotation." }],
    quiz: kind === "case" ? [] : Array.from({ length: 5 }, (_, index) => ({ id: `${id}:q${index + 1}`, prompt: `合成问题 ${index + 1}`, choices: ["合成选项甲", "合成选项乙", "合成选项丙", "合成选项丁"], correctChoiceIndex: 0, explanation: "合成测试解析。", evidenceIds: ["synthetic-evidence"] })),
    figures: [{ id: "synthetic-figure", sourceId: "synthetic-source-0", figureNumber: "Synthetic Figure 1", caption: "合成测试图注。", url: null, license: null, credit: null }],
    createdAt: `${date}T00:00:00.000Z`, generation: { provider: "codex", model: "synthetic-model", effort: "high", generatedAt: `${date}T00:00:00.000Z`, version: 1 },
  };
}

function response(value: unknown, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => value } as Response;
}

beforeEach(() => {
  mocks.date.mockReturnValue("2026-09-16");
  mocks.searchParams.mockReturnValue(new URLSearchParams());
  daily = { entries: [], run: null, configured: true, phase: "ready", error: null, refresh: vi.fn().mockResolvedValue(true) };
  sync = { phase: "current", configured: true, authenticated: true, remote: null, lastError: null, lastSyncedAt: null, backup: null,
    refresh: vi.fn().mockResolvedValue(true), signIn: vi.fn().mockResolvedValue(true), signOut: vi.fn().mockResolvedValue(true), connect: vi.fn().mockResolvedValue(true), resolveConflict: vi.fn().mockResolvedValue(true) };
  workbench = { hydrated: true, persistenceStatus: "saved", readingRecords: [], updateReadingRecord: vi.fn().mockReturnValue(true) };
  mocks.daily.mockImplementation(() => daily);
  mocks.sync.mockImplementation(() => sync);
  mocks.workbench.mockImplementation(() => workbench);
  fetcher = vi.fn<typeof fetch>().mockResolvedValue(response(entry()));
  vi.stubGlobal("fetch", fetcher);
});

it("keeps a two-day issue current on its rest day and shows the shared update time once", () => {
  mocks.date.mockReturnValue("2026-09-17");
  const currentCase = entry("case");
  daily.entries = [currentCase, entry("lesson")];
  daily.schedule = { intervalDays: 2, anchorDate: "2026-09-16", issueDate: "2026-09-16", nextUpdateDate: "2026-09-18" };
  const cards = () => <><DailyLearningCard kind="case" /><DailyLearningCard kind="lesson" /></>;
  const view = render(cards());
  expect(screen.getAllByText("本期更新")).toHaveLength(2);
  expect(screen.getByText("每两天更新 · 下期 2026-09-18 07:00")).toBeVisible();
  expect(screen.queryByText(/内容尚未就绪/)).not.toBeInTheDocument();
  daily.entries = [currentCase];
  view.rerender(cards());
  expect(within(screen.getByRole("region", { name: "Case" })).getByText("每两天更新 · 下期 2026-09-18 07:00")).toBeVisible();
});

it("shows every lesson item, renders diagnostic steps and treatment bullets, and accepts legacy previews", () => {
  const lesson = entry("lesson");
  lesson.preview = { sources: lesson.sources, figures: [], sections: [
    { key: "recognition", title: "概述", text: "旧版第一条", items: ["定义：合成概述第一条", "范围：合成概述最后一条"] },
    { key: "diagnosis", title: "诊断思路", text: "第一步", items: ["1. 先定位：合成第一步", "（2）再缩窄：合成第二步", "0.5 mm 的合成测量值"] },
    { key: "differential", title: "鉴别诊断", text: "合成备选", items: ["合成备选\n相似点：合成共同表现\n不支持或区分依据：合成条件性区分"] },
    { key: "treatment", title: "治疗", text: "第一项", items: ["观察：合成处理一", "干预：合成处理二", "随访：合成处理最后一项"] },
  ] };
  daily.entries = [lesson];
  render(<DailyLearningCard kind="lesson" />);
  fireEvent.click(screen.getByRole("tab", { name: "概述" }));
  expect(within(screen.getByRole("tabpanel")).getByText("合成概述最后一条", { exact: false })).toBeVisible();
  fireEvent.click(screen.getByRole("tab", { name: "诊断思路" }));
  expect(within(screen.getByRole("tabpanel")).getByRole("list").tagName).toBe("OL");
  expect(within(screen.getByRole("tabpanel")).getAllByRole("listitem").map((item) => item.textContent))
    .toEqual(["先定位：合成第一步", "再缩窄：合成第二步", "0.5 mm 的合成测量值"]);
  fireEvent.click(screen.getByRole("tab", { name: "治疗" }));
  expect(within(screen.getByRole("tabpanel")).getByRole("list").tagName).toBe("UL");
  expect(within(screen.getByRole("tabpanel")).getAllByRole("listitem")).toHaveLength(3);
});

it("shows only supported lesson tabs and keeps the summary available for old previews", () => {
  const lesson = entry("lesson");
  lesson.preview = { sources: lesson.sources, figures: [], sections: [
    { key: "diagnosis", title: "诊断思路", text: "原文未报告" },
    { key: "treatment", title: "治疗", text: "观察并复查合成指标" },
  ] };
  daily.entries = [lesson];
  render(<DailyLearningCard kind="lesson" />);
  expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["概述", "治疗"]);
  expect(screen.getByRole("tabpanel")).toHaveTextContent(lesson.summary);
  fireEvent.keyDown(screen.getByRole("tab", { name: "概述" }), { key: "ArrowRight" });
  expect(screen.getByRole("tabpanel")).toHaveTextContent("观察并复查合成指标");
  expect(screen.getByRole("tab", { name: "治疗" })).toHaveFocus();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("offers a quiet sign-in route instead of substituting synthetic examples for daily entries", () => {
  daily = { ...daily, phase: "signed-out", configured: false };
  render(<DailyLearningLibrary kind="case" />);
  expect(screen.getByText("登录私人服务后查看每日内容。")).toBeVisible();
  expect(screen.getByRole("link", { name: "前往设置登录" })).toHaveAttribute("href", "/settings#sync-settings-title");
  expect(screen.queryByRole("list")).not.toBeInTheDocument();
  expect(fetcher).not.toHaveBeenCalled();
});

it.each([
  ["case", "查看全部病例", "/cases?view=all"],
  ["lesson", "查看全部主题", "/learn?view=all"],
] as const)("keeps the %s catalog shortcut in the card header with or without published entries", (kind, label, href) => {
  const view = render(<DailyLearningCard kind={kind} />);
  const shortcut = within(view.container.querySelector("header")!).getByRole("link", { name: label });
  expect(shortcut).toHaveAttribute("href", href);
  daily.entries = [entry(kind)];
  view.rerender(<DailyLearningCard kind={kind} />);
  expect(screen.getAllByRole("link", { name: label })).toEqual([shortcut]);
});

it("lists available cases from both libraries without loading other articles", async () => {
  const selected = entry();
  daily.entries = [entry("case", "2026-09-17"), entry("lesson"), selected];
  mocks.workbench.mockReturnValue({
    ...workbench,
    personalEntries: [{ kind: "case", id: "synthetic-note", title: "合成个人病例", updatedAt: "2026-09-15T00:00:00Z" }],
  });
  render(<CaseReader contentId={selected.id} />);
  await screen.findByRole("heading", { name: selected.title, level: 1 });
  const list = within(screen.getByRole("navigation", { name: "病例列表" }));
  const links = list.getAllByRole("link");
  expect(links).toHaveLength(2);
  expect(links[0]).toHaveAccessibleName(selected.title);
  expect(links[0]).toHaveAttribute("aria-current", "page");
  expect(links[1]).toHaveAttribute("href", "/cases/notes/synthetic-note");
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it.each(["running", "failed", "partial"] as const)("shows the actual %s daily job state even before any entries exist", (status) => {
  daily.run = { date: "2026-09-16", status, startedAt: "2026-09-16T00:00:00Z", finishedAt: status === "running" ? null : "2026-09-16T01:00:00Z", caseCount: 0, lessonCount: 0, message: null };
  render(<DailyLearningCard kind="case" />);
  expect(screen.getByText(status === "running" ? "正在准备今天的内容，发布后会自动更新。" : status === "failed" ? "今天的内容更新未完成。已有内容仍保留在目录中。" : "今天已发布 0 篇病例、0 个疾病主题，本次更新尚未齐全。")).toBeVisible();
  expect(screen.queryByText("今日内容尚未就绪。")).not.toBeInTheDocument();
});

it("shows both daily cases, excludes future entries and marks an older issue with its actual date", () => {
  const first = entry();
  const second = entry("case", "2026-09-16", "abcdef654321");
  daily.entries = [entry("case", "2026-09-17"), second, first];
  const view = render(<DailyLearningCard kind="case" />);
  expect(screen.getAllByRole("article")).toHaveLength(2);
  expect(screen.getByText("今日更新")).toBeVisible();
  expect(screen.getByRole("link", { name: first.title })).toHaveAttribute("href", `/cases/daily/${first.id}`);
  expect(screen.queryByText("2026-09-17")).not.toBeInTheDocument();
  daily.entries = [entry("case", "2026-09-15")];
  view.rerender(<DailyLearningCard kind="case" />);
  expect(screen.getByText("最近一期")).toBeVisible();
  expect(screen.getByText("2026-09-15")).toBeVisible();
  expect(screen.queryByText("今日更新")).not.toBeInTheDocument();
  expect(screen.getByText("今日内容尚未就绪，先回看最近一期。")).toBeVisible();
});

it.each(["empty", "previous", "partial-today"] as const)("explains today's exhausted generation budget with %s content while keeping published entries", (state) => {
  daily.run = { date: "2026-09-16", status: "partial", startedAt: "2026-09-16T00:00:00Z", finishedAt: "2026-09-16T01:00:00Z", caseCount: 1, lessonCount: 0, message: "provider_budget_exhausted" };
  const kind = state === "partial-today" ? "case" : "lesson";
  const published = entry(kind, state === "previous" ? "2026-09-15" : "2026-09-16");
  daily.entries = state === "empty" ? [] : [published];
  const view = render(<DailyLearningCard kind={kind} />);
  expect(screen.getByText("本次更新已达到每日生成上限，尚未补齐今日内容。")).toBeVisible();
  if (state !== "empty") expect(screen.getByRole("link", { name: published.title })).toBeVisible();
  view.rerender(<DailyLearningLibrary kind={kind} />);
  expect(screen.getByText("本次更新已达到每日生成上限，尚未补齐今日内容。")).toBeVisible();
  daily.run = { ...daily.run, date: "2026-09-15" };
  view.rerender(<DailyLearningCard kind={kind} />);
  expect(screen.queryByText("本次更新已达到每日生成上限，尚未补齐今日内容。")).not.toBeInTheDocument();
});

it("keeps readable entries after refresh failure and gives the library a retry action", async () => {
  const lesson = entry("lesson");
  daily = { ...daily, phase: "error", error: "目录暂时无法更新。", entries: [lesson] };
  render(<DailyLearningLibrary kind="lesson" />);
  expect(screen.getByRole("link", { name: lesson.title })).toBeVisible();
  expect(screen.getByRole("alert")).toHaveTextContent("目录暂时无法更新。");
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "重试读取" })));
  expect(daily.refresh).toHaveBeenCalledOnce();
  expect(screen.getByRole("link", { name: lesson.title })).toBeVisible();
});

it("shows stored reading progress and expands historical entries without displaying vocabulary cards", () => {
  daily.entries = Array.from({ length: 9 }, (_, index) => entry("case", `2026-09-${String(16 - index).padStart(2, "0")}`));
  workbench.readingRecords = [{ id: "synthetic-reading", kind: "case", contentId: daily.entries[0]!.id, status: "completed", bookmarked: true, note: null,
    startedAt: "2026-09-16T00:00:00.000Z", completedAt: "2026-09-16T01:00:00.000Z", updatedAt: "2026-09-16T01:00:00.000Z", quizAnswers: {} }];
  const view = render(<DailyLearningLibrary kind="case" />);
  // 往期以三列卡片排布，默认两行（6 期），其余展开后显示。
  expect(screen.getAllByRole("listitem")).toHaveLength(6);
  expect(screen.getByText("已完成")).toBeVisible();
  const header = within(view.container.querySelector("header")!);
  fireEvent.click(header.getByRole("button", { name: "查看全部 9 期" }));
  expect(screen.getAllByRole("listitem")).toHaveLength(9);
  const collapse = header.getByRole("button", { name: "收起往期内容" });
  expect(collapse).toHaveAttribute("aria-expanded", "true");
  expect(screen.queryByText("synthetic term 0")).not.toBeInTheDocument();
  fireEvent.click(collapse);
  expect(screen.getAllByRole("listitem")).toHaveLength(6);
});

it("opens the full archive from the homepage shortcut and searches beyond the recent cards", () => {
  const older = {
    ...entry("case", "2026-09-08", "abcdef123457"),
    englishTitle: "Synthetic-Keyword in an older entry",
    summary: "合成往期摘要，含独有检索词。",
  };
  daily.entries = [
    ...Array.from({ length: 7 }, (_, index) => entry("case", `2026-09-${16 - index}`)),
    older,
    { ...entry("case", "2026-09-17"), englishTitle: older.englishTitle, summary: older.summary },
  ];
  const view = render(<DailyLearningLibrary kind="case" />);
  expect(screen.getAllByRole("listitem")).toHaveLength(6);
  expect(screen.queryByRole("link", { name: older.title })).not.toBeInTheDocument();
  const query = "  独有检索词  ＳＹＮＴＨＥＴＩＣ-keyword  ";
  view.rerender(<DailyLearningLibrary kind="case" query={query} />);
  expect(screen.getByRole("status")).toHaveTextContent("找到 1 条文献");
  expect(screen.getByRole("link", { name: older.title })).toBeVisible();
  view.rerender(<DailyLearningLibrary kind="case" query={`${query} 无匹配`} />);
  expect(screen.getByRole("status")).toHaveTextContent("没有匹配的文献");
  expect(screen.queryByRole("list")).not.toBeInTheDocument();
  view.rerender(<DailyLearningLibrary kind="case" query="  " />);
  expect(screen.getAllByRole("listitem")).toHaveLength(6);
  view.unmount();

  mocks.searchParams.mockReturnValue(new URLSearchParams("view=all"));
  render(<DailyLearningLibrary kind="case" />);
  expect(screen.getAllByRole("listitem")).toHaveLength(8);
  expect(screen.getByRole("link", { name: older.title })).toBeVisible();
});

it("loads a validated entry, links claims to quotes and renders external content only as escaped text", async () => {
  const data = entry();
  data.sections[0]!.items[0]!.text = "<img src=x onerror=alert(1)>";
  expect(isDailyLearningEntry(data)).toBe(true);
  fetcher.mockResolvedValue(response(data));
  render(<DailyLearningDetail kind="case" contentId={data.id} />);
  expect(await screen.findByRole("heading", { name: data.title, level: 1 })).toBeVisible();
  expect(fetcher).toHaveBeenCalledExactlyOnceWith(`/api/sync/learning/${data.id}`, expect.objectContaining({ credentials: "same-origin", cache: "no-store", redirect: "error" }));
  expect(screen.getAllByRole("link", { name: "查看证据 1" })[0]).toHaveAttribute("href", "#daily-evidence-1");
  expect(document.getElementById("daily-evidence-1")).toHaveTextContent("Synthetic evidence quotation.");
  expect(screen.getByText("<img src=x onerror=alert(1)>")).toBeVisible();
  expect(document.querySelector("img")).toBeNull();
  expect(screen.getByRole("link", { name: "在原文中查看图像" })).toHaveAttribute("rel", "noopener noreferrer");
  const figureTable = screen.getByRole("table", { name: "图像署名与许可" });
  expect(within(figureTable).getAllByRole("columnheader").map((cell) => cell.textContent)).toEqual(["图号", "署名", "许可", "原文"]);
  const figureCells = within(within(figureTable).getAllByRole("row")[1]!).getAllByRole("cell");
  expect(figureCells[1]).toHaveTextContent("原文未报告");
  expect(figureCells[2]).toHaveTextContent("原文未报告");
  expect(screen.queryByText("synthetic term 0")).not.toBeInTheDocument();
});

it("keeps lesson overview citations in the evidence section and skips unsupported chapters", async () => {
  const data = entry("lesson");
  data.sections[0] = { key: "recognition", title: "概述", items: [{ text: "合成概述段落。", evidenceIds: ["synthetic-evidence"] }] };
  data.sections[1] = { key: "tests", title: "检查", items: [{ text: "原文未报告", evidenceIds: [] }] };
  fetcher.mockResolvedValue(response(data));
  render(<DailyLearningDetail kind="lesson" contentId={data.id} />);
  await screen.findByRole("heading", { name: data.title });
  const overview = document.getElementById("daily-section-recognition")!;
  expect(overview).toHaveTextContent("合成概述段落。");
  expect(within(overview).queryByRole("link")).toBeNull();
  expect(document.getElementById("daily-section-tests")).toBeNull();
  expect(screen.queryByRole("link", { name: "检查" })).toBeNull();
  fireEvent.click(screen.getByText("摘要与概述的出处"));
  const references = screen.getByText("概述第 1 段");
  expect(within(references).getByRole("link", { name: "查看证据 1" })).toHaveAttribute("href", "#daily-evidence-1");
});

it("renders Case reasoning as ordered steps and differentials and treatment as cited bullets", async () => {
  const data = entry("case");
  data.sections[0] = { key: "diagnostic-timeline", title: "诊断思路", items: [
    { text: "先定位：合成定位线索。", evidenceIds: ["synthetic-evidence"] },
    { text: "再缩窄：合成关键检查。", evidenceIds: ["synthetic-evidence"] },
  ] };
  data.sections[1] = { key: "differential", title: "鉴别诊断", items: [{ text: "合成备选\n相似点：合成共同表现。\n不支持或仍待核实：合成条件性判断。", evidenceIds: ["synthetic-evidence"] }] };
  data.sections[2] = { key: "treatment", title: "治疗", items: [
    { text: "急性处理：合成处理一。", evidenceIds: ["synthetic-evidence"] },
    { text: "后续调整：合成处理二。", evidenceIds: ["synthetic-evidence"] },
  ] };
  fetcher.mockResolvedValue(response(data));
  render(<DailyLearningDetail kind="case" contentId={data.id} />);
  await screen.findByRole("heading", { name: data.title, level: 1 });
  const reasoning = document.getElementById("daily-section-diagnostic-timeline")!;
  expect(reasoning.querySelector("ol")?.children).toHaveLength(2);
  const differential = document.getElementById("daily-section-differential")!;
  expect(differential.querySelector("ul")?.children).toHaveLength(1);
  expect(differential).toHaveTextContent("不支持或仍待核实");
  const treatment = document.getElementById("daily-section-treatment")!;
  expect(treatment.querySelector("ul")?.children).toHaveLength(2);
  expect(within(treatment).getAllByRole("link", { name: "查看证据 1" })).toHaveLength(2);
});

it("places Case originals beside their cited examination and follow-up instead of the final gallery", async () => {
  const data = entry("case");
  data.figures = [1, 10].map((number) => ({ id: `synthetic-figure-${number}`, sourceId: data.sources[0]!.id, figureNumber: `Figure ${number}`, caption: `合成检查图注 ${number}`, url: "https://example.com/figure", license: "Synthetic license", credit: "Synthetic test authors", assetKey: String(number === 1 ? 1 : 2).repeat(64) }));
  data.sections[0] = { key: "eye-examination", title: "眼科检查", items: [{ text: "合成初诊检查见 Figure 1A。", evidenceIds: ["synthetic-evidence"] }] };
  data.sections[1] = { key: "follow-up", title: "随访", items: [{ text: "合成随访复查见 Fig. 10。", evidenceIds: ["synthetic-evidence"] }] };
  fetcher.mockResolvedValue(response(data));
  render(<DailyLearningDetail kind="case" contentId={data.id} />);
  await screen.findByRole("heading", { name: data.title });
  const initial = document.getElementById("daily-section-eye-examination")!;
  const followUp = document.getElementById("daily-section-follow-up")!;
  expect(within(initial).getByRole("img", { name: "Figure 1原文配图" })).toBeVisible();
  expect(within(initial).queryByRole("img", { name: "Figure 10原文配图" })).toBeNull();
  expect(within(followUp).getByRole("img", { name: "Figure 10原文配图" })).toBeVisible();
  const imaging = within(document.getElementById("daily-section-imaging")!);
  expect(imaging.getByText("合成检查图注 10")).toBeVisible();
  expect(document.getElementById("daily-figures")!.querySelectorAll("img")).toHaveLength(0);
  const link = screen.getByRole("link", { name: "Figure 10 · 回到正文配图" });
  expect(document.getElementById(link.getAttribute("href")!.slice(1))).toBeInTheDocument();
});

it.each(["case", "lesson"] as const)("pairs %s imaging with matching caption evidence and keeps other originals with their own captions", async (kind) => {
  const data = entry(kind);
  const firstSource = data.sources[0]!;
  const secondSource = data.sources[1] ?? { ...firstSource, id: "synthetic-source-1", url: "https://example.com/synthetic-second-source" };
  if (kind === "case") data.sources.push(secondSource);
  const first = { ...data.figures[0]!, id: "synthetic-first", figureNumber: "Figure 1",
    caption: "合成原文图注甲，检查所见甲。", credit: "Synthetic authors", license: "Synthetic license", assetKey: "1".repeat(64) };
  const duplicate = { ...first, id: "synthetic-second", sourceId: secondSource.id, figureNumber: "Fig. 1",
    caption: "合成另一来源图注乙。", assetKey: "2".repeat(64) };
  const metadata = { ...data.figures[0]!, id: "synthetic-metadata", figureNumber: "Figure 2",
    caption: "仅有合成图注丙。", url: `${firstSource.url}#figure-2` };
  data.figures = [first, duplicate, metadata];
  data.evidence.push(
    { id: "first-caption", sourceId: firstSource.id, locator: "jats:/article/body[1]/fig[1]/caption[1]", quote: first.caption },
    { id: "second-source-text", sourceId: secondSource.id, locator: "Synthetic source paragraph 1", quote: "Second synthetic source discussion." },
  );
  data.sections[0] = { key: "imaging", title: kind === "case" ? "多模态影像" : "影像阅片", items: [
    { text: "合成检查甲的影像描述见 Fig. 1A。", evidenceIds: ["first-caption", "second-source-text"] },
    { text: "另一段合成检查文字。", evidenceIds: ["second-source-text"] },
  ] };
  fetcher.mockResolvedValue(response(data));
  render(<DailyLearningDetail kind={kind} contentId={data.id} />);
  await screen.findByRole("heading", { name: data.title });

  const section = document.getElementById("daily-section-imaging")!;
  const description = within(section).getByText("合成检查甲的影像描述见 Fig. 1A。");
  const paired = within(description.nextElementSibling! as HTMLElement);
  const firstFigure = within(paired.getByRole("figure", { name: "Figure 1 讲解配图" }));
  expect(firstFigure.getByRole("img", { name: "Figure 1原文配图" })).toHaveAttribute("src", expect.stringContaining(first.assetKey));
  expect(firstFigure.getByText(first.caption)).toBeVisible();
  expect(paired.queryByRole("figure", { name: "Fig. 1 讲解配图" })).not.toBeInTheDocument();
  const originals = within(section.querySelector<HTMLElement>(".imaging-originals")!);
  const secondFigure = within(originals.getByRole("figure", { name: "Fig. 1 讲解配图" }));
  expect(secondFigure.getByRole("img", { name: "Fig. 1原文配图" })).toHaveAttribute("src", expect.stringContaining(duplicate.assetKey));
  expect(secondFigure.getByText(duplicate.caption)).toBeVisible();
  const captionOnly = within(originals.getByRole("figure", { name: "Figure 2 讲解配图" }));
  expect(captionOnly.getByText(metadata.caption)).toBeVisible();
  expect(captionOnly.queryByRole("img")).not.toBeInTheDocument();
  expect(captionOnly.getByRole("link", { name: /原图出处/ })).toHaveAttribute("href", metadata.url);
  expect(document.querySelector("#daily-figures img")).toBeNull();
});

it("renders exactly five four-choice questions and submits the daily question ids through existing reading actions", async () => {
  const data = entry("lesson");
  expect(isDailyLearningEntry(data)).toBe(true);
  fetcher.mockResolvedValue(response(data));
  render(<DailyLearningDetail kind="lesson" contentId={data.id} />);
  const quiz = await screen.findByRole("form", { name: "疾病学习自测" });
  const groups = within(quiz).getAllByRole("group");
  expect(groups).toHaveLength(5);
  for (const group of groups) {
    const choices = within(group).getAllByRole("radio");
    expect(choices).toHaveLength(4);
    fireEvent.click(choices[0]!);
  }
  fireEvent.click(within(quiz).getByRole("button", { name: "提交自测" }));
  expect(workbench.updateReadingRecord).toHaveBeenCalledWith("lesson", data.id, expect.objectContaining({ quizAnswers: Object.fromEntries(data.quiz.map((question) => [question.id, 0])) }));
});

it("keeps the case vocabulary section out of both the detail body and its chapter navigation", async () => {
  const data = entry();
  data.sections.push({ key: "vocabulary", title: "合成病例词汇专节", items: [{ text: "仅首页展示的合成病例词汇", evidenceIds: ["synthetic-evidence"] }] });
  fetcher.mockResolvedValue(response(data));
  render(<DailyLearningDetail kind="case" contentId={data.id} />);
  await screen.findByRole("heading", { name: data.title });
  expect(screen.queryByText("合成病例词汇专节")).not.toBeInTheDocument();
  expect(screen.queryByText("仅首页展示的合成病例词汇")).not.toBeInTheDocument();
  expect(document.getElementById("daily-section-vocabulary")).toBeNull();
  expect(screen.getByRole("navigation", { name: "每日文献章节" }).querySelector('[href="#daily-section-vocabulary"]')).toBeNull();
});

it("rejects malformed daily quizzes before showing their clinical content", async () => {
  const data = entry("lesson");
  data.quiz = data.quiz.slice(0, 4);
  fetcher.mockResolvedValue(response(data));
  render(<DailyLearningDetail kind="lesson" contentId={data.id} />);
  expect(await screen.findByRole("alert")).toHaveTextContent("暂时无法读取");
  expect(screen.queryByRole("heading", { name: data.title })).not.toBeInTheDocument();
  expect(screen.queryByRole("form", { name: "疾病学习自测" })).not.toBeInTheDocument();
});

it("preserves a successfully read article when rereading fails and hides raw error details", async () => {
  const data = entry();
  fetcher.mockResolvedValueOnce(response(data)).mockRejectedValueOnce(new Error("SYNTHETIC-PRIVATE-ERROR"));
  render(<DailyLearningDetail kind="case" contentId={data.id} />);
  await screen.findByRole("heading", { name: data.title });
  fireEvent.click(screen.getByRole("button", { name: "重新读取" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("当前正文已保留");
  expect(screen.getByRole("heading", { name: data.title })).toBeVisible();
  expect(screen.queryByText("SYNTHETIC-PRIVATE-ERROR")).not.toBeInTheDocument();
});

it("cancels an obsolete detail request and ignores its late response after navigating to another entry", async () => {
  const first = entry();
  const second = entry("case", "2026-09-16", "abcdef654321");
  let resolveFirst!: (value: Response) => void;
  fetcher.mockImplementationOnce(() => new Promise<Response>((resolve) => { resolveFirst = resolve; })).mockResolvedValueOnce(response(second));
  const view = render(<DailyLearningDetail kind="case" contentId={first.id} />);
  const signal = fetcher.mock.calls[0]![1]!.signal;
  view.rerender(<DailyLearningDetail kind="case" contentId={second.id} />);
  expect(signal?.aborted).toBe(true);
  expect(await screen.findByRole("heading", { name: second.title })).toBeVisible();
  await act(async () => resolveFirst(response(first)));
  expect(screen.queryByRole("heading", { name: first.title })).not.toBeInTheDocument();
  expect(screen.getByRole("heading", { name: second.title })).toBeVisible();
});

it("hides loaded content immediately after logout and never fetches an invalid daily id", async () => {
  const data = entry();
  const view = render(<DailyLearningDetail kind="case" contentId={data.id} />);
  await screen.findByRole("heading", { name: data.title });
  sync = { ...sync, authenticated: false, phase: "signed-out" };
  view.rerender(<DailyLearningDetail kind="case" contentId={data.id} />);
  expect(screen.queryByRole("heading", { name: data.title })).not.toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "登录后继续阅读" })).toBeVisible();
  view.rerender(<DailyLearningDetail kind="case" contentId="invalid-id" />);
  expect(screen.getByRole("heading", { name: "未找到这份每日内容" })).toBeVisible();
  expect(fetcher).toHaveBeenCalledOnce();
});

it("handles an expired session and not-found responses without rendering article payloads", async () => {
  const data = entry();
  fetcher.mockResolvedValueOnce(response(data, 401)).mockResolvedValueOnce(response(data, 404));
  const view = render(<DailyLearningDetail kind="case" contentId={data.id} />);
  expect(await screen.findByRole("heading", { name: "登录后继续阅读" })).toBeVisible();
  expect(sync.refresh).toHaveBeenCalledOnce();
  const second = entry("case", "2026-09-16", "abcdef654321");
  view.rerender(<DailyLearningDetail kind="case" contentId={second.id} />);
  await waitFor(() => expect(screen.getByRole("heading", { name: "未找到这份每日内容" })).toBeVisible());
  expect(screen.queryByRole("heading", { name: data.title })).not.toBeInTheDocument();
});

it("forgets a signed-out session's article while a new login reloads or fails", async () => {
  const data = entry();
  const view = render(<DailyLearningDetail kind="case" contentId={data.id} />);
  await screen.findByRole("heading", { name: data.title });
  sync = { ...sync, authenticated: false, phase: "signed-out" };
  view.rerender(<DailyLearningDetail kind="case" contentId={data.id} />);
  expect(screen.queryByRole("heading", { name: data.title })).not.toBeInTheDocument();

  let rejectReload!: (reason: unknown) => void;
  fetcher.mockImplementationOnce(() => new Promise<Response>((_resolve, reject) => { rejectReload = reject; }));
  sync = { ...sync, authenticated: true, phase: "current" };
  view.rerender(<DailyLearningDetail kind="case" contentId={data.id} />);
  expect(screen.getByRole("status")).toHaveTextContent("正在读取正文与原文证据");
  expect(screen.queryByRole("heading", { name: data.title })).not.toBeInTheDocument();
  await act(async () => rejectReload(new Error("SYNTHETIC-NETWORK-FAILURE")));
  expect(screen.getByRole("alert")).toHaveTextContent("暂时无法读取");
  expect(screen.queryByRole("heading", { name: data.title })).not.toBeInTheDocument();
  expect(screen.queryByText(/当前正文已保留/)).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "重试读取" }));
  expect(await screen.findByRole("heading", { name: data.title })).toBeVisible();
  expect(fetcher).toHaveBeenCalledTimes(3);
});

it("shows a retry after a stalled detail request times out and ignores a late body", async () => {
  vi.useFakeTimers();
  const data = entry();
  let resolve!: (value: Response) => void;
  fetcher.mockImplementation(() => new Promise<Response>((done) => { resolve = done; }));
  render(<DailyLearningDetail kind="case" contentId={data.id} />);
  await act(async () => vi.advanceTimersByTime(15_000));
  expect(screen.getByRole("alert")).toHaveTextContent("读取超时");
  expect(screen.getByRole("button", { name: "重试读取" })).toBeEnabled();
  await act(async () => resolve(response(data)));
  expect(screen.queryByRole("heading", { name: data.title })).not.toBeInTheDocument();
});
