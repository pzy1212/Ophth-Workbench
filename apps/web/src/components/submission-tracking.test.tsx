import { projects, type Project } from "@ophth-workbench/shared";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { useSync } from "@/components/sync-provider";
import type { SubmissionRecord, SubmissionsResponse } from "@/lib/submissions-contract";

import { SubmissionTracking } from "./submission-tracking";

const mocks = vi.hoisted(() => ({ useSync: vi.fn(), useWorkbench: vi.fn() }));
vi.mock("@/components/sync-provider", () => ({ useSync: mocks.useSync }));
vi.mock("@/lib/workbench-store", () => ({ useWorkbench: mocks.useWorkbench }));

const now = "2026-10-25T06:00:00.000Z";
const snappUrl = "https://submission.springernature.com/submission-details/11111111-2222-4333-8444-555555555555";
let sync: ReturnType<typeof useSync>;
let local: { hydrated: boolean; projects: readonly Project[]; persistenceStatus: string; updateProject: ReturnType<typeof vi.fn> };
let fetcher: ReturnType<typeof vi.fn<typeof fetch>>;

function directory(): SubmissionsResponse {
  return {
    configured: true,
    service: { online: true, heartbeatAt: now },
    providers: [
      { id: "bmmb", label: "Springer Nature", platform: "snapp", loginUrl: "https://link.springernature.com/home/", connectionState: "disconnected", lastCheckedAt: null, lastSuccessAt: null, errorCode: null, autoRefresh: false, nextRefreshAt: null, activeJob: null, discoveredAt: null, discoveredItems: [] },
      { id: "iovs", label: "IOVS", platform: "ejp", loginUrl: "https://iovs.msubmit.net/", connectionState: "disconnected", lastCheckedAt: null, lastSuccessAt: null, errorCode: null, autoRefresh: false, nextRefreshAt: null, activeJob: null, discoveredAt: null, discoveredItems: [] },
    ],
    submissions: [],
    deletedSubmissions: [],
  };
}

function manuscript(overrides: Partial<SubmissionRecord> = {}): SubmissionRecord {
  return {
    id: "synthetic-submission", provider: "bmmb", journalName: "BMMB", title: "Synthetic biomechanics manuscript",
    manuscriptId: "SYN-2026-001", projectId: projects[0].id, detailUrl: null, autoFillIdentity: false, enabled: true,
    rawStatus: "Under Review", status: "under-review", statusDate: "2026-10-24",
    lastCheckedAt: now, lastSuccessAt: now, lastErrorCode: null,
    history: [{ id: "synthetic-history", rawStatus: "With Editor", status: "with-editor", statusDate: "2026-10-21", observedAt: "2026-10-21T01:00:00.000Z" }],
    ...overrides,
  };
}

function response(body: unknown, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => body } as Response;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

async function settle() { await act(async () => {}); }

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(now));
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  sync = {
    phase: "current", configured: true, authenticated: true, localAccess: true, remote: null, lastError: null, lastSyncedAt: now, backup: null,
    refresh: vi.fn().mockResolvedValue(true), signIn: vi.fn().mockResolvedValue(true), signOut: vi.fn().mockResolvedValue(true),
    connect: vi.fn().mockResolvedValue(true), resolveConflict: vi.fn().mockResolvedValue(true),
  };
  local = { hydrated: true, projects: [{ ...projects[0], status: "submitted" }], persistenceStatus: "saved", updateProject: vi.fn().mockReturnValue(true) };
  mocks.useSync.mockImplementation(() => sync);
  mocks.useWorkbench.mockImplementation(() => local);
  fetcher = vi.fn<typeof fetch>().mockResolvedValue(response(directory()));
  vi.stubGlobal("fetch", fetcher);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("SubmissionTracking", () => {
  it("fits multiple manuscripts into one compact list with their actual journal badges", async () => {
    local.projects = [];
    const records = Array.from({ length: 8 }, (_, index) => manuscript({ id: `synthetic-submission-${index}`, projectId: null, journalName: index === 0 ? "BMMB" : "BMC Ophthalmology", title: `Synthetic manuscript ${index + 1}`, manuscriptId: `SYN-${index + 1}`, status: index === 0 ? "with-editor" : "under-review" }));
    fetcher.mockResolvedValue(response({ ...directory(), submissions: records }));
    render(<SubmissionTracking compact />);
    await settle();
    const list = screen.getByRole("list", { name: "项目与论文列表" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(8);
    expect(within(list).getByText("with editor")).toBeVisible();
    expect(within(list).getAllByText("under review")).toHaveLength(7);
    expect(within(list).getByRole("link", { name: "BMMB：Synthetic manuscript 1" })).toHaveAttribute("href", "/projects#submission-heading");
    expect(within(list).getByRole("link", { name: "BMC Ophthalmology：Synthetic manuscript 2" })).toHaveAttribute("href", "/projects#submission-heading");
    expect(screen.getByRole("img", { name: "稿件状态：编辑处理 1 篇，审稿中 7 篇" })).toBeInTheDocument();
    expect(local.updateProject).not.toHaveBeenCalled();
  });

  it("shows tracked manuscripts together with unlinked local papers without duplicating linked projects", async () => {
    const unlinked = { ...projects[0], id: "synthetic-local-paper", shortCode: "SYN-LOCAL", name: "Synthetic local writing project" };
    local.projects = [projects[0], unlinked];
    fetcher.mockResolvedValue(response({ ...directory(), submissions: [manuscript()] }));
    render(<SubmissionTracking compact />);
    await settle();
    const papers = screen.getByRole("list", { name: "项目与论文列表" });
    expect(within(papers).getAllByRole("listitem")).toHaveLength(1);
    expect(within(papers).getByRole("link", { name: "BMMB：Synthetic biomechanics manuscript" })).toBeVisible();
    const active = screen.getByRole("list", { name: "进行中的项目" });
    expect(within(active).getAllByRole("listitem")).toHaveLength(1);
    expect(within(active).getByRole("link", { name: `${unlinked.shortCode} ${unlinked.name}` })).toHaveAttribute("href", "/projects");
    expect(screen.queryByRole("link", { name: new RegExp(projects[0].name) })).not.toBeInTheDocument();
  });

  it("keeps the last submission on homepage read failure and shows provider login expiry", async () => {
    const data = { ...directory(), submissions: [manuscript()] };
    data.providers[0]!.connectionState = "login_required";
    fetcher.mockResolvedValue(response(data));
    render(<SubmissionTracking compact />);
    await settle();
    expect(screen.getByText("请在本机登录投稿网站后重新检查。")).toBeVisible();
    fetcher.mockRejectedValueOnce(new Error("SYNTHETIC-READ-FAILURE"));
    await act(async () => window.dispatchEvent(new Event("focus")));
    expect(screen.getByRole("alert")).toHaveTextContent("保留上次读取");
    expect(screen.getByRole("link", { name: "BMMB：Synthetic biomechanics manuscript" })).toBeVisible();
  });

  it("clears homepage submission data on sign-out and distinguishes paused or unread records", async () => {
    fetcher.mockResolvedValue(response({ ...directory(), submissions: [manuscript({ enabled: false, rawStatus: null, status: "unknown", lastSuccessAt: null, statusDate: null, history: [] })] }));
    const view = render(<SubmissionTracking compact />);
    await settle();
    expect(screen.getByText("tracking paused")).toBeVisible();
    sync = { ...sync, authenticated: false, phase: "signed-out" };
    view.rerender(<SubmissionTracking compact />);
    expect(screen.queryByRole("link", { name: "BMMB：Synthetic biomechanics manuscript" })).not.toBeInTheDocument();
    expect(screen.getByText("登录私人服务后查看投稿状态。")).toBeVisible();
  });

  it("requires a private-service session and hides unused providers", async () => {
    sync = { ...sync, configured: false, authenticated: false, phase: "unconfigured" };
    const view = render(<SubmissionTracking />);
    expect(screen.getByText("投稿跟踪需要本机私人服务。")).toBeVisible();
    expect(fetcher).not.toHaveBeenCalled();
    sync = { ...sync, configured: true, authenticated: true, phase: "current" };
    view.rerender(<SubmissionTracking />);
    await settle();
    expect(screen.getByText("还没有跟踪的稿件")).toBeVisible();
    expect(screen.queryByRole("group", { name: "IOVS 连接" })).not.toBeInTheDocument();
  });

  it("leaves tracking editable while the worker is offline but disables unavailable browser actions", async () => {
    const data = { ...directory(), submissions: [manuscript()] }; data.service.online = false;
    fetcher.mockResolvedValue(response(data));
    render(<SubmissionTracking />);
    await settle();
    expect(screen.getByText(/自动检查服务暂未运行/)).toBeVisible();
    expect(screen.getAllByRole("button", { name: "连接账号" })[0]).toBeDisabled();
    expect(screen.getByRole("button", { name: "添加稿件" })).toBeEnabled();
  });

  it("tracks a pasted Springer Nature detail URL automatically without typing title, manuscript ID or first-author confirmation", async () => {
    render(<SubmissionTracking />);
    await settle();
    fireEvent.click(screen.getByRole("button", { name: "添加稿件" }));
    expect(screen.queryByText(/第一作者/)).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("粘贴投稿链接或确认邮件（自动识别）"), { target: { value: `${snappUrl}?utm_source=email` } });
    expect(screen.getByText("Springer Nature 详情页")).toBeVisible();
    expect(screen.getByText("将自动从网页读取标题与期刊")).toBeVisible();

    const pendingRecord = manuscript({ title: "待自动读取（11111111）", journalName: null, manuscriptId: null, projectId: null, detailUrl: snappUrl, autoFillIdentity: true, rawStatus: null, status: "unknown", statusDate: null, lastSuccessAt: null, history: [] });
    fetcher.mockResolvedValueOnce(response({ ...directory(), submissions: [pendingRecord] }));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "自动读取并跟踪" })));
    expect(JSON.parse(String(fetcher.mock.calls[1]![1]!.body))).toEqual({
      action: "track",
      provider: "bmmb",
      providerLabel: "Springer Nature",
      platform: "snapp",
      loginUrl: "https://link.springernature.com/home/",
      journalName: null,
      title: null,
      manuscriptId: null,
      projectId: null,
      detailUrl: snappUrl,
    });
    expect(screen.getByRole("heading", { name: "待自动读取（11111111）" })).toBeVisible();
  });

  it("parses confirmation emails and supports selecting any journal beyond BMMB and IOVS", async () => {
    render(<SubmissionTracking />);
    await settle();
    fireEvent.click(screen.getByRole("button", { name: "添加稿件" }));
    fireEvent.change(screen.getByLabelText("粘贴投稿链接或确认邮件（自动识别）"), {
      target: {
        value: 'Thank you for submitting your manuscript "Synthetic Corneal OCT Study" to Ophthalmology.\nManuscript Number: OPHTHA-D-26-00412\nhttps://www.editorialmanager.com/ophtha/default2.aspx',
      },
    });
    expect(screen.getByLabelText("投稿期刊（支持搜索或输入任意期刊）")).toHaveValue("Ophthalmology");
    expect(screen.getByLabelText("稿件标题")).toHaveValue("Synthetic Corneal OCT Study");
    expect(screen.getByLabelText("稿件编号（选填）")).toHaveValue("OPHTHA-D-26-00412");

    const emProvider = { id: "em-ophtha", label: "Ophthalmology", platform: "editorial-manager" as const, loginUrl: "https://www.editorialmanager.com/ophtha/", connectionState: "disconnected" as const, lastCheckedAt: null, lastSuccessAt: null, errorCode: null, autoRefresh: false, nextRefreshAt: null, activeJob: null, discoveredAt: null, discoveredItems: [] };
    const emRecord = manuscript({ id: "synthetic-ophtha", provider: "em-ophtha", journalName: "Ophthalmology", title: "Synthetic Corneal OCT Study", manuscriptId: "OPHTHA-D-26-00412", projectId: null, rawStatus: null, status: "unknown", lastSuccessAt: null, history: [] });
    fetcher.mockResolvedValueOnce(response({ ...directory(), providers: [...directory().providers, emProvider], submissions: [emRecord] }));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "开始跟踪" })));
    expect(JSON.parse(String(fetcher.mock.calls[1]![1]!.body))).toEqual({
      action: "track",
      provider: "em-ophtha",
      providerLabel: "Ophthalmology",
      platform: "editorial-manager",
      loginUrl: "https://www.editorialmanager.com/ophtha/",
      journalName: "Ophthalmology",
      title: "Synthetic Corneal OCT Study",
      manuscriptId: "OPHTHA-D-26-00412",
      projectId: null,
    });
    expect(within(screen.getByRole("group", { name: "Ophthalmology 连接" })).getByRole("button", { name: "连接账号" })).toBeVisible();
  });

  it("discovers manuscripts from a connected portal, hides unused seed providers, and imports with one click", async () => {
    const data = directory();
    data.providers[0]!.connectionState = "connected";
    data.providers[0]!.discoveredAt = now;
    data.providers[0]!.discoveredItems = [
      { title: "Synthetic Discovered BMC Paper", manuscriptId: "BMCO-26-001", journal: "BMC Ophthalmology", rawStatus: "With Editor", status: "with-editor", statusDate: "2026-10-24", detailUrl: snappUrl },
    ];
    data.providers[1]!.connectionState = "error";
    fetcher.mockResolvedValue(response(data));
    render(<SubmissionTracking />);
    await settle();
    fireEvent.click(screen.getByRole("button", { name: "添加稿件" }));
    expect(screen.getByRole("button", { name: "从账号导入" })).toBeVisible();
    expect(screen.queryByRole("button", { name: /不想手填/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "从账号导入" }));
    const existingAccounts = screen.getByRole("group", { name: "已有账号" });
    expect(within(existingAccounts).getByRole("button", { name: "Springer Nature" })).toBeVisible();
    expect(within(existingAccounts).queryByRole("button", { name: "IOVS" })).not.toBeInTheDocument();
    expect(screen.getByText("Synthetic Discovered BMC Paper")).toBeVisible();

    const imported = manuscript({ id: "synthetic-bmc", provider: "bmmb", journalName: "BMC Ophthalmology", title: "Synthetic Discovered BMC Paper", manuscriptId: "BMCO-26-001", detailUrl: snappUrl, rawStatus: "With Editor", status: "with-editor", statusDate: "2026-10-24" });
    fetcher.mockResolvedValueOnce(response({ ...data, submissions: [imported] }));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "加入跟踪" })));
    expect(JSON.parse(String(fetcher.mock.calls.at(-1)![1]!.body))).toEqual({
      action: "track",
      provider: "bmmb",
      providerLabel: "Springer Nature",
      platform: "snapp",
      loginUrl: "https://link.springernature.com/home/",
      journalName: "BMC Ophthalmology",
      title: "Synthetic Discovered BMC Paper",
      manuscriptId: "BMCO-26-001",
      projectId: null,
      detailUrl: snappUrl,
      initialObservation: { rawStatus: "With Editor", status: "with-editor", statusDate: "2026-10-24" },
    });
    expect(screen.getByText("已在跟踪")).toBeVisible();
  });

  it("retains form values after a failed save", async () => {
    render(<SubmissionTracking />);
    await settle();
    fireEvent.click(screen.getByRole("button", { name: "添加稿件" }));
    fireEvent.change(screen.getByLabelText("稿件标题"), { target: { value: "Synthetic unsaved manuscript" } });
    fetcher.mockResolvedValueOnce(response({ error: "duplicate_submission" }, 409));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "开始跟踪" })));
    expect(screen.getByRole("alert")).toHaveTextContent("已经在跟踪列表中");
    expect(screen.getByLabelText("稿件标题")).toHaveValue("Synthetic unsaved manuscript");
  });

  it("shows raw status and history without changing project data until an explicit adoption", async () => {
    fetcher.mockResolvedValue(response({ ...directory(), submissions: [manuscript()] }));
    render(<SubmissionTracking />);
    await settle();
    expect(screen.getByText("Under Review")).toBeVisible();
    expect(local.updateProject).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("状态历史 · 1 条"));
    expect(screen.getByText("With Editor")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "采用到项目阶段：审稿中" }));
    const project = local.projects[0]!;
    expect(local.updateProject).toHaveBeenCalledExactlyOnceWith(project.id, {
      name: project.name, shortCode: project.shortCode, researchQuestion: project.researchQuestion, status: "under-review",
      nextAction: project.nextAction, targetJournal: project.targetJournal ?? "", deadline: project.deadline ?? "", blocker: project.blocker ?? "", note: project.note ?? "",
    });
  });

  it("does not adopt unknown or failed status, and respects workspace conflicts", async () => {
    const data = { ...directory(), submissions: [manuscript({ status: "unknown", rawStatus: "Awaiting Local Checks" })] };
    fetcher.mockResolvedValue(response(data));
    const view = render(<SubmissionTracking />);
    await settle();
    expect(screen.queryByRole("button", { name: /采用到项目阶段/ })).not.toBeInTheDocument();
    fetcher.mockResolvedValue(response({ ...data, submissions: [manuscript({ lastErrorCode: "network_unavailable" })] }));
    await act(async () => window.dispatchEvent(new Event("focus")));
    expect(screen.queryByRole("button", { name: /采用到项目阶段/ })).not.toBeInTheDocument();
    fetcher.mockResolvedValue(response({ ...data, submissions: [manuscript()] }));
    await act(async () => window.dispatchEvent(new Event("focus")));
    sync = { ...sync, phase: "conflict" };
    view.rerender(<SubmissionTracking />);
    expect(screen.getByRole("button", { name: "采用到项目阶段：审稿中" })).toBeDisabled();
    expect(local.updateProject).not.toHaveBeenCalled();
  });

  it("queues a login request without claiming the account is connected", async () => {
    const initial = { ...directory(), submissions: [manuscript()] };
    fetcher.mockResolvedValue(response(initial));
    render(<SubmissionTracking />);
    await settle();
    const next = { ...initial, providers: directory().providers };
    next.providers[0]!.activeJob = { id: "synthetic-job", action: "connect", state: "queued", createdAt: now, startedAt: null };
    fetcher.mockResolvedValueOnce(response(next));
    await act(async () => fireEvent.click(within(screen.getByRole("group", { name: "Springer Nature 连接" })).getByRole("button", { name: "连接账号" })));
    expect(JSON.parse(String(fetcher.mock.calls[1]![1]!.body))).toEqual({ action: "connect", provider: "bmmb" });
    expect(screen.getByText("正在准备本机登录窗口…")).toBeVisible();
    expect(screen.queryByText("已连接")).not.toBeInTheDocument();
  });

  it("preserves tracked status on failed pause and only changes after a confirmed server response", async () => {
    const data = { ...directory(), submissions: [manuscript()] };
    fetcher.mockResolvedValue(response(data));
    render(<SubmissionTracking />);
    await settle();
    fetcher.mockRejectedValueOnce(new Error("SYNTHETIC-PRIVATE-SERVER-TEXT"));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "暂停跟踪" })));
    expect(screen.getByRole("button", { name: "暂停跟踪" })).toBeEnabled();
    expect(screen.queryByText(/SYNTHETIC-PRIVATE/)).not.toBeInTheDocument();
    fetcher.mockResolvedValueOnce(response({ ...data, submissions: [manuscript({ enabled: false })] }));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "暂停跟踪" })));
    expect(screen.getByText("tracking paused")).toBeVisible();
    expect(screen.getByRole("button", { name: "恢复跟踪" })).toBeEnabled();
  });

  it("changes automatic checks only after server confirmation and preserves the setting on failure", async () => {
    const data = { ...directory(), submissions: [manuscript()] };
    fetcher.mockResolvedValue(response(data));
    render(<SubmissionTracking />);
    await settle();
    const checkbox = screen.getByLabelText("自动检查 Springer Nature");
    const pending = deferred<Response>();
    fetcher.mockReturnValueOnce(pending.promise);
    fireEvent.click(checkbox);
    expect(checkbox).not.toBeChecked();
    expect(checkbox).toBeDisabled();
    expect(JSON.parse(String(fetcher.mock.calls.at(-1)![1]!.body))).toEqual({ action: "settings", provider: "bmmb", autoRefresh: true });
    const enabled = { ...data, providers: directory().providers };
    enabled.providers[0]!.autoRefresh = true;
    await act(async () => pending.resolve(response(enabled)));
    expect(checkbox).toBeChecked();
    expect(checkbox).toBeEnabled();
    fetcher.mockRejectedValueOnce(new Error("SYNTHETIC-SETTING-FAILURE"));
    await act(async () => fireEvent.click(checkbox));
    expect(checkbox).toBeChecked();
    expect(screen.getByRole("alert")).toHaveTextContent("操作未确认完成");
  });

  it("requires confirmation to delete a tracking record and restores it with its history", async () => {
    const record = manuscript();
    const data = { ...directory(), submissions: [record] };
    fetcher.mockResolvedValue(response(data));
    render(<SubmissionTracking />);
    await settle();
    const remove = screen.getByRole("button", { name: "删除跟踪" });
    fireEvent.click(remove);
    fireEvent.keyDown(screen.getByRole("button", { name: "取消" }), { key: "Escape" });
    expect(fetcher).toHaveBeenCalledTimes(1);
    fireEvent.click(remove);
    fetcher.mockResolvedValueOnce(response({ ...data, submissions: [], deletedSubmissions: [{ id: record.id, title: record.title, provider: record.provider, journalName: record.journalName, manuscriptId: record.manuscriptId, deletedAt: now }] }));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "确认删除" })));
    expect(JSON.parse(String(fetcher.mock.calls.at(-1)![1]!.body))).toEqual({ action: "delete", id: record.id });
    expect(screen.queryByRole("article", { name: record.title })).not.toBeInTheDocument();
    fireEvent.click(screen.getByText("已删除稿件 · 1 篇"));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: `恢复跟踪：${record.title}` })));
    expect(JSON.parse(String(fetcher.mock.calls.at(-1)![1]!.body))).toEqual({ action: "restore", id: record.id });
    expect(screen.getByRole("article", { name: record.title })).toBeVisible();
    expect(screen.getByText("状态历史 · 1 条")).toBeVisible();
  });

  it("polls active work at five seconds, idle work at thirty, and skips hidden pages", async () => {
    const data = directory();
    data.providers[0]!.activeJob = { id: "synthetic-job", action: "refresh", state: "running", createdAt: now, startedAt: now };
    fetcher.mockResolvedValueOnce(response(data));
    render(<SubmissionTracking />);
    await settle();
    expect(fetcher).toHaveBeenCalledTimes(1);
    await act(async () => vi.advanceTimersByTimeAsync(5_000));
    expect(fetcher).toHaveBeenCalledTimes(2);
    await act(async () => vi.advanceTimersByTimeAsync(29_999));
    expect(fetcher).toHaveBeenCalledTimes(2);
    await act(async () => vi.advanceTimersByTimeAsync(1));
    expect(fetcher).toHaveBeenCalledTimes(3);
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    await act(async () => vi.advanceTimersByTimeAsync(30_000));
    expect(fetcher).toHaveBeenCalledTimes(3);
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    await act(async () => document.dispatchEvent(new Event("visibilitychange")));
    expect(fetcher).toHaveBeenCalledTimes(4);
  });

  it("clears cached manuscripts immediately when the service session expires and recovers from timeouts", async () => {
    const late = deferred<Response>();
    fetcher.mockReturnValueOnce(late.promise);
    render(<SubmissionTracking />);
    await act(async () => vi.advanceTimersByTimeAsync(15_000));
    expect(screen.getByRole("alert")).toHaveTextContent("读取超时");
    fetcher.mockResolvedValueOnce(response({ ...directory(), submissions: [manuscript()] }));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "重新读取状态" })));
    expect(screen.getByRole("heading", { name: "Synthetic biomechanics manuscript" })).toBeVisible();
    fetcher.mockResolvedValueOnce(response({ error: "unauthorized" }, 401));
    await act(async () => window.dispatchEvent(new Event("focus")));
    expect(screen.queryByRole("heading", { name: "Synthetic biomechanics manuscript" })).not.toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("登录已失效");
    expect(sync.refresh).toHaveBeenCalledOnce();
  });
});
