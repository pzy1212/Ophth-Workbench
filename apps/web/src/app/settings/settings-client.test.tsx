import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SettingsClient } from "./settings-client";

const { resetLocalData, importSnapshot, retryPersistence, loadStoredSnapshot, getStoredSnapshot, getUnreadSnapshot, storageState } = vi.hoisted(() => ({
  resetLocalData: vi.fn(),
  importSnapshot: vi.fn(),
  retryPersistence: vi.fn(),
  loadStoredSnapshot: vi.fn(),
  getStoredSnapshot: vi.fn(),
  getUnreadSnapshot: vi.fn(),
  storageState: {
    hydrated: true,
    persistenceStatus: "saved" as "saved" | "memory-only" | "recovery-needed" | "conflict",
  },
}));

vi.mock("@/lib/workbench-store", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/workbench-store")>(),
  getUnreadSnapshot,
  getStoredSnapshot,
  useWorkbench: () => ({
    hydrated: storageState.hydrated,
    persistenceStatus: storageState.persistenceStatus,
    inboxItems: [{ id: "inbox-synthetic-1" }, { id: "inbox-synthetic-2" }],
    projects: [{ id: "project-synthetic-1" }],
    reminders: [
      {
        id: "reminder-synthetic-1",
        title: "合成提醒一",
        createdAt: "2026-09-01T08:00:00+08:00",
        dueAt: "2026-09-03T09:30:00+08:00",
        location: "合成研究室",
        completedAt: null,
      },
      {
        id: "reminder-synthetic-2",
        title: "合成提醒二",
        createdAt: "2026-09-01T09:00:00+08:00",
        dueAt: null,
        location: null,
        completedAt: "2026-09-02T10:00:00+08:00",
      },
    ],
    wardEncounters: [{ id: "ward-synthetic-1", synthetic: true }],
    calendarEvents: [{ id: "calendar-synthetic-1" }],
    auditEvents: [{ id: "audit-synthetic-1", action: "ward.create" }],
    readingRecords: [],
    personalEntries: [],
    resetLocalData,
    importSnapshot,
    retryPersistence,
    loadStoredSnapshot,
  }),
}));

let downloadedFileName = "";
const createObjectURL = vi.fn((blob: Blob) => {
  void blob;
  return "blob:settings-snapshot";
});
const revokeObjectURL = vi.fn();

it.each([
  ["saved", "导出 JSON 快照", "snapshot"],
  ["conflict", "下载存储版本", "stored-snapshot"],
  ["recovery-needed", "下载原始不可读快照", "unread-snapshot"],
] as const)("names %s snapshot downloads by Shanghai date around midnight", (status, button, prefix) => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-09-11T17:00:00Z"));
  try {
    storageState.persistenceStatus = status;
    getStoredSnapshot.mockReturnValue("synthetic-stored-snapshot");
    getUnreadSnapshot.mockReturnValue("synthetic-unread-snapshot");
    render(<SettingsClient />);
    fireEvent.click(screen.getByRole("button", { name: button }));
    expect(downloadedFileName).toBe(`ophth-workbench-${prefix}-2026-09-12.json`);
  } finally {
    vi.useRealTimers();
  }
});

function readBlob(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => resolve(String(reader.result)));
    reader.addEventListener("error", () => reject(reader.error));
    reader.readAsText(blob);
  });
}

beforeEach(() => {
  resetLocalData.mockReset().mockReturnValue(true);
  importSnapshot.mockReset().mockReturnValue(true);
  retryPersistence.mockReset();
  loadStoredSnapshot.mockReset().mockReturnValue(true);
  getStoredSnapshot.mockReset().mockReturnValue(null);
  getUnreadSnapshot.mockReset().mockReturnValue(null);
  storageState.hydrated = true;
  storageState.persistenceStatus = "saved";
  createObjectURL.mockClear();
  revokeObjectURL.mockClear();
  downloadedFileName = "";

  Object.defineProperty(URL, "createObjectURL", {
    configurable: true,
    value: createObjectURL,
  });
  Object.defineProperty(URL, "revokeObjectURL", {
    configurable: true,
    value: revokeObjectURL,
  });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function click(
    this: HTMLAnchorElement,
  ) {
    downloadedFileName = this.download;
  });
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    return window.setTimeout(() => callback(0), 0);
  });
});

const importFixture = {
  version: 1,
  inboxItems: [],
  projects: [],
  reminders: [{
    id: "reminder-synthetic-import",
    title: "SYNTHETIC-IMPORT-CONTENT",
    createdAt: "2026-09-01T08:00:00+08:00",
    dueAt: null,
    location: null,
    completedAt: null,
  }],
  wardEncounters: [],
  calendarEvents: [],
  auditEvents: [],
  readingRecords: [],
  personalEntries: [],
};

function chooseSnapshot(text = JSON.stringify(importFixture), size?: number) {
  const file = new File([text], "SYNTHETIC-PRIVATE-FILENAME.json", { type: "application/json" });
  if (size !== undefined) Object.defineProperty(file, "size", { value: size });
  fireEvent.change(screen.getByLabelText("选择工作台 JSON 快照"), { target: { files: [file] } });
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("SettingsClient", () => {
  it("explains conflicting versions and exports current-page and stored snapshots separately", async () => {
    storageState.persistenceStatus = "conflict";
    const storedRaw = JSON.stringify(importFixture);
    getStoredSnapshot.mockReturnValue(storedRaw);
    render(<SettingsClient />);
    expect(screen.getByText("存在不同版本")).toBeInTheDocument();
    expect(screen.getByText(/另一标签页已保存不同版本/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "重试保存当前记录" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "导出 JSON 快照" }));
    const currentBlob = createObjectURL.mock.calls[0]?.[0];
    if (!currentBlob) throw new Error("Missing current-page snapshot");
    const current = JSON.parse(await readBlob(currentBlob));
    expect(current.reminders[0].title).toBe("合成提醒一");
    fireEvent.click(screen.getByRole("button", { name: "下载存储版本" }));
    const storedBlob = createObjectURL.mock.calls[1]?.[0];
    if (!storedBlob) throw new Error("Missing stored snapshot");
    expect(await readBlob(storedBlob)).toBe(storedRaw);
    expect(downloadedFileName).toMatch(/^ophth-workbench-stored-snapshot-/);
    expect(loadStoredSnapshot).not.toHaveBeenCalled();
    expect(importSnapshot).not.toHaveBeenCalled();

    getStoredSnapshot.mockReturnValue(null);
    fireEvent.click(screen.getByRole("button", { name: "下载存储版本" }));
    expect(screen.getByRole("status")).toHaveTextContent("存储版本无法读取或已被移除");
  });

  it("requires confirmation before abandoning page edits and retains the confirmation after a failed load", async () => {
    storageState.persistenceStatus = "conflict";
    loadStoredSnapshot.mockReturnValueOnce(false).mockImplementationOnce(() => {
      storageState.persistenceStatus = "saved";
      return true;
    });
    render(<SettingsClient />);
    fireEvent.click(screen.getByRole("button", { name: "载入已保存版本" }));
    expect(loadStoredSnapshot).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "保留本页更改" })).toHaveFocus();
    fireEvent.keyDown(screen.getByRole("group", { name: "确认放弃本页更改并载入已保存版本？" }), { key: "Escape" });
    expect(screen.queryByRole("button", { name: "确认载入已保存版本" })).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: "载入已保存版本" })).toHaveFocus());

    fireEvent.click(screen.getByRole("button", { name: "载入已保存版本" }));
    fireEvent.click(screen.getByRole("button", { name: "确认载入已保存版本" }));
    expect(screen.getByRole("status")).toHaveTextContent("本页内容未改变");
    expect(screen.getByRole("button", { name: "确认载入已保存版本" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "确认载入已保存版本" }));
    expect(loadStoredSnapshot).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("button", { name: "确认载入已保存版本" })).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("本页未保存更改已放弃");
    expect(importSnapshot).not.toHaveBeenCalled();
    expect(resetLocalData).not.toHaveBeenCalled();
  });

  it("starts an empty workspace only after confirmation and preserves current records on failed storage", () => {
    importSnapshot.mockReturnValueOnce(false).mockReturnValueOnce(true);
    render(<SettingsClient />);
    fireEvent.click(screen.getByRole("button", { name: "开始空白工作台" }));
    expect(importSnapshot).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "取消清空" })).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "确认开始空白工作台" }));
    expect(screen.getByRole("status")).toHaveTextContent("当前数据保持原样");
    expect(screen.getByRole("group", { name: "确认清空记录并开始使用？" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "确认开始空白工作台" }));
    expect(importSnapshot).toHaveBeenLastCalledWith({ version: 1, inboxItems: [], projects: [], reminders: [], wardEncounters: [], calendarEvents: [], auditEvents: [], readingRecords: [], personalEntries: [] });
    expect(screen.getByRole("status")).toHaveTextContent("已开始空白工作台");
    expect(resetLocalData).not.toHaveBeenCalled();
  });

  it.each(["memory-only", "recovery-needed"] as const)(
    "describes %s data as held in memory rather than successfully saved",
    (persistenceStatus) => {
      storageState.persistenceStatus = persistenceStatus;
      render(<SettingsClient />);

      expect(screen.getByText(/当前内容仅保留在内存/)).toBeInTheDocument();
      expect(screen.getByText("仅保留在内存", { exact: true })).toBeVisible();
      expect(screen.queryByText("本地存储正常")).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "导出 JSON 快照" })).toBeEnabled();

      if (persistenceStatus === "recovery-needed") {
        expect(screen.getByText(/不包含无法读取的原快照/)).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "清空本地数据" }));
        expect(screen.getByText(/重置还会删除当前无法读取的原快照/)).toBeInTheDocument();
      }
    },
  );

  it("keeps a failed reset open for an explicit retry without claiming data changed", () => {
    resetLocalData.mockReturnValueOnce(false).mockReturnValueOnce(true);
    render(<SettingsClient />);

    fireEvent.click(screen.getByRole("button", { name: "清空本地数据" }));
    fireEvent.click(screen.getByRole("button", { name: "确认重置本地数据" }));

    expect(screen.getByRole("status")).toHaveTextContent("当前页面内容和原快照均保持原样");
    expect(screen.getByRole("status")).not.toHaveTextContent("本地数据已重置为仓库提供");
    expect(screen.getByRole("button", { name: "确认重置本地数据" })).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "确认重置本地数据" }));
    expect(screen.getByRole("status")).toHaveTextContent("本地数据已清空，可以开始使用");
    expect(screen.queryByRole("button", { name: "确认重置本地数据" })).not.toBeInTheDocument();
  });

  it("does not expose seed counts or enable a reset before local data is loaded", () => {
    storageState.hydrated = false;
    render(<SettingsClient />);

    expect(screen.getByRole("button", { name: "清空本地数据" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "选择 JSON 快照" })).toBeDisabled();
    expect(screen.getAllByText("—")).toHaveLength(7);
  });

  it("exports the current store collections as a local JSON snapshot", async () => {
    render(<SettingsClient />);

    fireEvent.click(screen.getByRole("button", { name: "导出 JSON 快照" }));

    expect(createObjectURL).toHaveBeenCalledOnce();
    const blob = createObjectURL.mock.calls[0]?.[0];
    expect(blob).toBeInstanceOf(Blob);
    if (!(blob instanceof Blob)) throw new Error("Snapshot download did not receive a Blob");
    expect(JSON.parse(await readBlob(blob))).toMatchObject({
      version: 1,
      inboxItems: [{ id: "inbox-synthetic-1" }, { id: "inbox-synthetic-2" }],
      projects: [{ id: "project-synthetic-1" }],
      reminders: [
        {
          id: "reminder-synthetic-1",
          dueAt: "2026-09-03T09:30:00+08:00",
          location: "合成研究室",
          completedAt: null,
        },
        {
          id: "reminder-synthetic-2",
          dueAt: null,
          location: null,
          completedAt: "2026-09-02T10:00:00+08:00",
        },
      ],
      wardEncounters: [{ id: "ward-synthetic-1" }],
      calendarEvents: [{ id: "calendar-synthetic-1" }],
      auditEvents: [{ id: "audit-synthetic-1", action: "ward.create" }],
      readingRecords: [],
      personalEntries: [],
    });
    expect(downloadedFileName).toMatch(/^ophth-workbench-snapshot-\d{4}-\d{2}-\d{2}\.json$/);
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:settings-snapshot");
    expect(screen.getByRole("status")).toHaveTextContent("JSON 快照已交给浏览器下载");
  });

  it("requires a clear second action before resetting local data", () => {
    render(<SettingsClient />);

    fireEvent.click(screen.getByRole("button", { name: "清空本地数据" }));

    expect(resetLocalData).not.toHaveBeenCalled();
    expect(screen.getByText("确认覆盖当前本地数据？")).toBeInTheDocument();
    expect(screen.getByText(/将替换 1 个 Projects、2 条 Inbox、1 条 Ward、1 条 Calendar 和 2 条 Todo List/)).toHaveTextContent(
      "同时清空 0 条学习记录、0 篇个人材料及 1 条 Ward 操作记录",
    );

    const confirmButton = screen.getByRole("button", { name: "确认重置本地数据" });
    expect(confirmButton).toHaveFocus();
    fireEvent.click(confirmButton);

    expect(resetLocalData).toHaveBeenCalledOnce();
    expect(screen.getByRole("status")).toHaveTextContent("本地数据已清空，可以开始使用");
  });

  it("shows only validated collection counts and requires confirmation to replace data", async () => {
    render(<SettingsClient />);
    chooseSnapshot();

    const preview = await screen.findByRole("group", { name: "校验通过，确认替换当前数据？" });
    const counts = within(preview).getByLabelText("待导入记录数量");
    expect(within(counts).getAllByRole("definition").map((item) => item.textContent)).toEqual(["0", "0", "0", "0", "1", "0", "0"]);
    await waitFor(() => expect(screen.getByRole("button", { name: "取消导入" })).toHaveFocus());
    expect(screen.queryByText("SYNTHETIC-IMPORT-CONTENT")).not.toBeInTheDocument();
    expect(screen.queryByText("SYNTHETIC-PRIVATE-FILENAME.json")).not.toBeInTheDocument();
    expect(importSnapshot).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "确认替换并导入" }));
    expect(importSnapshot).toHaveBeenCalledWith(importFixture);
    expect(screen.getByRole("status")).toHaveTextContent("快照已导入并保存到当前浏览器");
    expect(screen.queryByRole("group", { name: "校验通过，确认替换当前数据？" })).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: "选择 JSON 快照" })).toHaveFocus());
  });

  it.each([
    "{SYNTHETIC-BAD-CONTENT",
    JSON.stringify({ ...importFixture, version: 999 }),
    JSON.stringify({ ...importFixture, reminders: [{ ...importFixture.reminders[0], title: null }] }),
  ])("rejects invalid snapshots without displaying source values or changing the store", async (text) => {
    render(<SettingsClient />);
    chooseSnapshot(text);

    expect(await screen.findByRole("alert")).toHaveTextContent("文件不是有效的工作台快照");
    expect(importSnapshot).not.toHaveBeenCalled();
    expect(screen.queryByText(/SYNTHETIC-BAD-CONTENT|SYNTHETIC-PRIVATE-FILENAME/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "确认替换并导入" })).not.toBeInTheDocument();

    chooseSnapshot();
    expect(await screen.findByRole("button", { name: "确认替换并导入" })).toBeEnabled();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("rejects oversized files before reading them", () => {
    const read = vi.spyOn(FileReader.prototype, "readAsText");
    render(<SettingsClient />);
    chooseSnapshot("{}", 10 * 1024 * 1024 + 1);

    expect(screen.getByRole("alert")).toHaveTextContent("文件超过 10 MB");
    expect(read).not.toHaveBeenCalled();
    expect(importSnapshot).not.toHaveBeenCalled();
  });

  it("handles file read failures without exposing error details", async () => {
    vi.spyOn(FileReader.prototype, "readAsText").mockImplementation(function (this: FileReader) {
      Object.defineProperty(this, "error", { value: new DOMException("SYNTHETIC-READ-ERROR") });
      this.dispatchEvent(new ProgressEvent("error"));
    });
    render(<SettingsClient />);
    chooseSnapshot();

    expect(await screen.findByRole("alert")).toHaveTextContent("无法读取这个文件");
    expect(screen.queryByText("SYNTHETIC-READ-ERROR")).not.toBeInTheDocument();
    expect(importSnapshot).not.toHaveBeenCalled();
  });

  it("can cancel a pending read and ignores its stale completion", async () => {
    const readers: FileReader[] = [];
    vi.spyOn(FileReader.prototype, "readAsText").mockImplementation(function (this: FileReader) { readers.push(this); });
    render(<SettingsClient />);
    chooseSnapshot();
    expect(screen.getByRole("button", { name: "正在本机校验快照" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "清空本地数据" })).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: "取消读取" }));
    const reader = readers[0];
    if (!reader) throw new Error("File reader was not created");
    Object.defineProperty(reader, "result", { value: JSON.stringify(importFixture) });
    reader.dispatchEvent(new ProgressEvent("load"));

    expect(screen.queryByRole("button", { name: "确认替换并导入" })).not.toBeInTheDocument();
    expect(importSnapshot).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByRole("button", { name: "选择 JSON 快照" })).toHaveFocus());
  });

  it("keeps import and reset confirmations exclusive and supports Escape cancellation", async () => {
    render(<SettingsClient />);
    fireEvent.click(screen.getByRole("button", { name: "清空本地数据" }));
    chooseSnapshot();
    await screen.findByRole("button", { name: "确认替换并导入" });
    expect(screen.queryByRole("button", { name: "确认重置本地数据" })).not.toBeInTheDocument();

    fireEvent.keyDown(screen.getByRole("button", { name: "取消导入" }), { key: "Escape" });
    await waitFor(() => expect(screen.getByRole("button", { name: "选择 JSON 快照" })).toHaveFocus());
    expect(importSnapshot).not.toHaveBeenCalled();

    chooseSnapshot();
    await screen.findByRole("button", { name: "确认替换并导入" });
    fireEvent.click(screen.getByRole("button", { name: "清空本地数据" }));
    expect(screen.queryByRole("button", { name: "确认替换并导入" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "确认重置本地数据" })).toHaveFocus();
  });

  it("keeps the validated preview available after failed persistence and allows retry", async () => {
    importSnapshot.mockReturnValueOnce(false).mockReturnValueOnce(true);
    render(<SettingsClient />);
    chooseSnapshot();
    fireEvent.click(await screen.findByRole("button", { name: "确认替换并导入" }));

    expect(screen.getByRole("alert")).toHaveTextContent("当前数据和原快照未改变");
    expect(screen.getByRole("button", { name: "确认替换并导入" })).toBeEnabled();
    expect(screen.getByRole("status")).not.toHaveTextContent("快照已导入");

    fireEvent.click(screen.getByRole("button", { name: "确认替换并导入" }));
    expect(importSnapshot).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("status")).toHaveTextContent("快照已导入并保存");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("downloads the unread snapshot bytes separately from the current memory snapshot", async () => {
    storageState.persistenceStatus = "recovery-needed";
    const raw = "{SYNTHETIC-UNREAD-SNAPSHOT";
    getUnreadSnapshot.mockReturnValue(raw);
    render(<SettingsClient />);
    fireEvent.click(screen.getByRole("button", { name: "下载原始不可读快照" }));

    const blob = createObjectURL.mock.calls[0]?.[0];
    if (!blob) throw new Error("Missing raw snapshot download");
    expect(await readBlob(blob)).toBe(raw);
    expect(downloadedFileName).toMatch(/^ophth-workbench-unread-snapshot-\d{4}-\d{2}-\d{2}\.json$/);
    expect(screen.queryByText(raw)).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("原始不可读快照已交给浏览器下载");
  });

  it("keeps raw download failures generic and reports a failed retry accurately", () => {
    storageState.persistenceStatus = "recovery-needed";
    getUnreadSnapshot.mockImplementation(() => { throw new Error("SYNTHETIC-PRIVATE-ERROR"); });
    render(<SettingsClient />);
    fireEvent.click(screen.getByRole("button", { name: "下载原始不可读快照" }));
    expect(screen.getByRole("status")).toHaveTextContent("无法下载原始快照");
    expect(screen.queryByText("SYNTHETIC-PRIVATE-ERROR")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "重试读取本地快照" }));
    expect(retryPersistence).toHaveBeenCalledOnce();
    expect(screen.getByRole("status")).toHaveTextContent("仍无法恢复本地存储");
  });

  it("retries memory-only persistence and reports successful recovery", () => {
    storageState.persistenceStatus = "memory-only";
    retryPersistence.mockImplementation(() => { storageState.persistenceStatus = "saved"; });
    render(<SettingsClient />);
    fireEvent.click(screen.getByRole("button", { name: "重试保存当前记录" }));

    expect(retryPersistence).toHaveBeenCalledOnce();
    expect(screen.getByRole("status")).toHaveTextContent("本地存储已恢复");
    expect(screen.queryByRole("button", { name: "重试保存当前记录" })).not.toBeInTheDocument();
  });
});
