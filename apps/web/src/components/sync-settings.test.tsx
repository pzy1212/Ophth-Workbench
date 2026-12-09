import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { useSync } from "@/components/sync-provider";
import type { PersistedState } from "@/lib/snapshot-schema";
import type { RemoteSnapshot } from "@/lib/sync-contract";

import { SyncSettings } from "./sync-settings";
import { SyncStatusCard } from "./sync-status-card";

const mocks = vi.hoisted(() => ({ useSync: vi.fn(), useWorkbench: vi.fn(), download: vi.fn() }));
vi.mock("@/components/sync-provider", () => ({ useSync: mocks.useSync }));
vi.mock("@/lib/workbench-store", () => ({ useWorkbench: mocks.useWorkbench }));
vi.mock("@/lib/json-download", () => ({ downloadJsonText: mocks.download }));

let sync: ReturnType<typeof useSync>;
let local: PersistedState & { hydrated: boolean; persistenceStatus: string };
const timestamp = "2026-09-16T01:00:00.000Z";

function snapshot(): PersistedState {
  return { version: 1, inboxItems: [], projects: [], reminders: [], wardEncounters: [], calendarEvents: [], readingRecords: [], personalEntries: [], auditEvents: [] };
}

function remote(empty = false): RemoteSnapshot {
  return {
    protocol: 1, serverId: "synthetic-private-server", revision: empty ? 0 : 2,
    contentHash: empty ? null : "a".repeat(64), updatedAt: empty ? null : timestamp,
    snapshot: empty ? null : { ...snapshot(), reminders: [{ id: "synthetic-remote-reminder", title: "合成服务器待办", createdAt: timestamp, dueAt: null, location: null, completedAt: null }] },
  };
}

function linked(phase: "unlinked" | "conflict" | "current" = "unlinked", empty = false) {
  sync = { ...sync, phase, configured: true, authenticated: true, remote: remote(empty) };
}

beforeEach(() => {
  mocks.download.mockReset();
  local = { ...snapshot(), hydrated: true, persistenceStatus: "saved" };
  sync = {
    phase: "unconfigured", configured: false, authenticated: false, remote: null, lastError: null, lastSyncedAt: null, backup: null,
    refresh: vi.fn().mockResolvedValue(true), signIn: vi.fn().mockResolvedValue(true), signOut: vi.fn().mockResolvedValue(true),
    connect: vi.fn().mockResolvedValue(true), resolveConflict: vi.fn().mockResolvedValue(true),
  };
  mocks.useSync.mockImplementation(() => sync);
  mocks.useWorkbench.mockImplementation(() => local);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("explains an unconfigured private service without uploading data or showing successful sync", async () => {
  render(<SyncSettings />);
  expect(screen.getByText("未配置")).toBeVisible();
  expect(screen.getByText(/启用 Linux 主机上的私人服务/)).toBeVisible();
  expect(screen.queryByLabelText("服务密码")).not.toBeInTheDocument();
  expect(screen.queryByText("已同步")).not.toBeInTheDocument();
  expect(sync.connect).not.toHaveBeenCalled();
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "刷新状态" })));
  expect(sync.refresh).toHaveBeenCalledOnce();
});

it("submits the password once and clears it while login is pending and after failure", async () => {
  sync = { ...sync, phase: "signed-out", configured: true };
  let finish!: (result: boolean) => void;
  vi.mocked(sync.signIn).mockImplementation(() => new Promise<boolean>((resolve) => { finish = resolve; }));
  render(<SyncSettings />);
  const input = screen.getByLabelText("服务密码");
  fireEvent.change(input, { target: { value: "synthetic-test-password" } });
  fireEvent.click(screen.getByRole("button", { name: "登录私人服务" }));
  expect(sync.signIn).toHaveBeenCalledExactlyOnceWith("synthetic-test-password");
  expect(input).toHaveValue("");
  expect(input).toBeDisabled();
  await act(async () => finish(false));
  expect(input).toHaveValue("");
  expect(input).not.toBeDisabled();
  expect(screen.getByRole("alert")).toHaveTextContent("登录未完成");
  expect(sync.connect).not.toHaveBeenCalled();
});

it("requires an explicit confirmation before establishing the first server snapshot", async () => {
  linked("unlinked", true);
  render(<SyncSettings />);
  expect(screen.getByRole("button", { name: "从服务器载入并同步" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "从服务器载入并同步" })).toHaveAccessibleDescription("服务器尚无快照");
  expect(screen.getByRole("button", { name: "下载服务器快照" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "以本机数据开始同步" }));
  const confirmation = screen.getByRole("region", { name: "确认建立同步" });
  expect(confirmation).toHaveTextContent("包括 Ward 记录");
  expect(within(confirmation).getByRole("button", { name: "取消" })).toHaveFocus();
  expect(sync.connect).not.toHaveBeenCalled();
  await act(async () => fireEvent.click(within(confirmation).getByRole("button", { name: "确认开始同步" })));
  expect(sync.connect).toHaveBeenCalledExactlyOnceWith("local");
});

it("compares counts, downloads both complete snapshots and confirms replacing the local workspace", async () => {
  linked();
  local.reminders = [
    { id: "synthetic-local-1", title: "合成本机待办甲", createdAt: timestamp, dueAt: null, location: null, completedAt: null },
    { id: "synthetic-local-2", title: "合成本机待办乙", createdAt: timestamp, dueAt: null, location: null, completedAt: null },
  ];
  render(<SyncSettings />);
  const table = screen.getByRole("table", { name: "本机与服务器记录数" });
  expect(within(table).getAllByRole("columnheader").map((cell) => cell.textContent)).toEqual(["记录", "本机", "服务器"]);
  const row = within(table).getByRole("rowheader", { name: "待办" }).closest<HTMLElement>('[role="row"]')!;
  expect(within(row).getAllByRole("cell").map((cell) => cell.textContent)).toEqual(["2", "1"]);
  fireEvent.click(screen.getByRole("button", { name: "下载本机快照" }));
  fireEvent.click(screen.getByRole("button", { name: "下载服务器快照" }));
  expect(JSON.parse(mocks.download.mock.calls[0]![0]).reminders).toEqual(local.reminders);
  expect(JSON.parse(mocks.download.mock.calls[1]![0])).toEqual(sync.remote?.snapshot);
  expect(JSON.parse(mocks.download.mock.calls[0]![0])).not.toHaveProperty("hydrated");
  expect(mocks.download.mock.calls[0]![1]).toMatch(/^ophth-workbench-local-.*\.json$/);
  fireEvent.click(screen.getByRole("button", { name: "从服务器载入并同步" }));
  expect(sync.connect).not.toHaveBeenCalled();
  const confirmation = screen.getByRole("region", { name: "确认替换本机数据" });
  await act(async () => fireEvent.click(within(confirmation).getByRole("button", { name: "确认载入服务器版本" })));
  expect(sync.connect).toHaveBeenCalledExactlyOnceWith("remote");
});

it("retains a conflict until an explicit choice and restores focus after keyboard cancellation", async () => {
  linked("conflict");
  render(<SyncSettings />);
  const trigger = screen.getByRole("button", { name: "使用本机版本" });
  fireEvent.click(trigger);
  fireEvent.keyDown(screen.getByRole("region", { name: "确认替换服务器数据" }), { key: "Escape" });
  await waitFor(() => expect(trigger).toHaveFocus());
  expect(sync.resolveConflict).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "使用服务器版本" }));
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "确认载入服务器版本" })));
  expect(sync.resolveConflict).toHaveBeenCalledExactlyOnceWith("remote");
  expect(sync.connect).not.toHaveBeenCalled();
});

it.each(["local", "remote"] as const)("rejects an obsolete confirmation when the %s version changed", (direction) => {
  linked("conflict");
  const view = render(<SyncSettings />);
  fireEvent.click(screen.getByRole("button", { name: "使用本机版本" }));
  if (direction === "local") local.reminders = [{ id: "synthetic-newer", title: "合成新待办", createdAt: timestamp, dueAt: null, location: null, completedAt: null }];
  else sync.remote = { ...sync.remote!, revision: 3 };
  view.rerender(<SyncSettings />);
  expect(screen.getByRole("button", { name: "确认使用本机版本" })).toBeDisabled();
  expect(screen.getByText("预览后数据已有变化，请取消后重新选择版本。")).toBeVisible();
  expect(sync.resolveConflict).not.toHaveBeenCalled();
});

it("blocks either source while local persistence is unsafe and keeps snapshot downloads available", () => {
  linked("conflict");
  local.persistenceStatus = "memory-only";
  render(<SyncSettings />);
  expect(screen.getByRole("button", { name: "使用本机版本" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "使用服务器版本" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "下载本机快照" })).not.toBeDisabled();
  expect(screen.getByText(/请先处理下方的本机存储问题/)).toBeVisible();
});

it("reports backup failure independently from a current sync and keeps restore verification separate", () => {
  linked("current");
  sync.lastSyncedAt = timestamp;
  sync.backup = { lastSuccessAt: timestamp, lastRestoreCheckAt: null, lastErrorAt: "2026-09-16T02:00:00.000Z" };
  render(<SyncSettings />);
  expect(screen.getByText("已同步")).toBeVisible();
  expect(screen.getByText("最近备份未成功")).toBeVisible();
  expect(screen.getByText("最近恢复验证").parentElement).toHaveTextContent("尚无记录");
  expect(screen.queryByText("已有备份")).not.toBeInTheDocument();
});

it("offers a retry while offline and shows safe download failures without raw errors", async () => {
  linked("conflict");
  mocks.download.mockImplementation(() => { throw new Error("SYNTHETIC-PRIVATE-ERROR-BODY"); });
  const view = render(<SyncSettings />);
  fireEvent.click(screen.getByRole("button", { name: "下载服务器快照" }));
  expect(screen.getByRole("alert")).toHaveTextContent("快照下载未成功");
  expect(screen.queryByText(/SYNTHETIC-PRIVATE/)).not.toBeInTheDocument();
  sync.phase = "offline";
  view.rerender(<SyncSettings />);
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "重试连接" })));
  expect(sync.refresh).toHaveBeenCalledOnce();
  expect(sync.resolveConflict).not.toHaveBeenCalled();
});


it("shows automatic local saving and backup times without account or server controls", () => {
  linked("current");
  sync.localAccess = true;
  sync.lastSyncedAt = timestamp;
  sync.backup = { lastSuccessAt: timestamp, lastRestoreCheckAt: timestamp, lastErrorAt: null };
  render(<SyncSettings />);
  expect(screen.getByRole("heading", { name: "本机保存与备份" })).toBeVisible();
  expect(screen.getByText("已保存", { exact: true })).toBeVisible();
  expect(screen.getByText("本机工作台")).toBeVisible();
  expect(screen.getByText("最近自动保存").parentElement).not.toHaveTextContent("尚无记录");
  expect(screen.getByText("最近成功备份").parentElement).not.toHaveTextContent("尚无记录");
  expect(screen.getByText("最近恢复验证").parentElement).not.toHaveTextContent("尚无记录");
  expect(screen.queryByLabelText("服务密码")).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /登录|同步|选择数据/ })).not.toBeInTheDocument();
  expect(screen.queryByText(/服务器/)).not.toBeInTheDocument();
  expect(sync.connect).not.toHaveBeenCalled();
});

it.each(["unlinked", "signed-out"] as const)("keeps local %s preparation free of sign-in and routine data-choice controls", (phase) => {
  linked("unlinked", true);
  sync = { ...sync, phase, authenticated: phase !== "signed-out", localAccess: true };
  render(<SyncSettings />);
  expect(screen.getByRole("heading", { name: "本机保存与备份" })).toBeVisible();
  expect(screen.queryByLabelText("服务密码")).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /登录|同步|使用本机|服务器/ })).not.toBeInTheDocument();
  expect(screen.queryByRole("table")).not.toBeInTheDocument();
});

it.each(["local", "remote"] as const)("preserves explicit local-mode conflict recovery using the %s records", async (direction) => {
  linked("conflict");
  sync.localAccess = true;
  render(<SyncSettings />);
  expect(screen.getByRole("table", { name: "记录数量比较" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "下载当前页面记录" }));
  fireEvent.click(screen.getByRole("button", { name: "下载已保存记录" }));
  expect(JSON.parse(mocks.download.mock.calls[0]![0])).toEqual(snapshot());
  expect(JSON.parse(mocks.download.mock.calls[1]![0])).toEqual(sync.remote?.snapshot);
  fireEvent.click(screen.getByRole("button", { name: direction === "local" ? "保留当前页面记录" : "使用已保存记录" }));
  const confirmation = screen.getByRole("region", { name: direction === "local" ? "确认替换已保存记录" : "确认载入已保存记录" });
  expect(within(confirmation).getByRole("button", { name: "取消" })).toHaveFocus();
  expect(sync.resolveConflict).not.toHaveBeenCalled();
  await act(async () => fireEvent.click(within(confirmation).getByRole("button", { name: direction === "local" ? "确认保留当前页面记录" : "确认使用已保存记录" })));
  expect(sync.resolveConflict).toHaveBeenCalledExactlyOnceWith(direction);
  expect(sync.connect).not.toHaveBeenCalled();
});

it("offers local save retry while keeping the reported failure visible", async () => {
  linked("current");
  sync = { ...sync, phase: "offline", localAccess: true, lastError: "本机保存暂时不可用，当前页面记录已保留。" };
  render(<SyncSettings />);
  expect(screen.getByRole("alert")).toHaveTextContent(sync.lastError!);
  expect(screen.queryByRole("button", { name: /登录/ })).not.toBeInTheDocument();
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "重试保存" })));
  expect(sync.refresh).toHaveBeenCalledOnce();
});

it.each([
  ["current", "已自动保存到本机"],
  ["syncing", "保存中"],
  ["offline", "可继续编辑，连接恢复后会自动重试。"],
] as const)("uses local save language in the home card for %s", (phase, description) => {
  linked("current");
  sync = { ...sync, phase, localAccess: true };
  render(<SyncStatusCard />);
  expect(screen.getByText(description, { exact: true })).toBeVisible();
  expect(screen.getByRole("link", { name: "查看保存与备份" })).toHaveAttribute("href", "/settings#sync-settings-title");
  expect(screen.queryByText(/私人|服务器|登录/)).not.toBeInTheDocument();
});
