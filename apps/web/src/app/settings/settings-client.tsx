"use client";

import { Database, Download, FileDown, FileUp, RefreshCcw, RotateCcw, Trash2, Upload } from "lucide-react";
import { useEffect, useRef, useState, type ChangeEvent } from "react";

import { getLocalIsoDate } from "@/lib/format";
import {
  CalendarMark, CaseMark, InboxMark, LearnMark, ProjectMark, SettingsMark, TodoMark, WardMark,
} from "@/components/navigation-icons";
import { Roll } from "@/components/spectrum/roll";
import { SyncSettings } from "@/components/sync-settings";
import { getStoredSnapshot, getUnreadSnapshot, parseSnapshot, useWorkbench, type PersistedState } from "@/lib/workbench-store";

import { AppearanceSettings } from "./appearance-settings";
import { downloadSnapshotText } from "./snapshot-download";

type Feedback =
  | { tone: "success" | "error"; message: string; kind?: "retry" }
  | null;

type Confirmation = { kind: "reset" } | { kind: "empty" } | { kind: "load-stored" } | { kind: "import"; snapshot: PersistedState } | null;

const maxSnapshotBytes = 10 * 1024 * 1024;

function getDownloadName(exportedAt: string) {
  return `ophth-workbench-snapshot-${getLocalIsoDate(new Date(exportedAt))}.json`;
}

export function SettingsClient() {
  const {
    hydrated,
    persistenceStatus,
    inboxItems,
    projects,
    reminders,
    wardEncounters,
    calendarEvents,
    auditEvents,
    readingRecords,
    personalEntries,
    resetLocalData,
    importSnapshot,
    retryPersistence,
    loadStoredSnapshot,
  } = useWorkbench();
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [confirmation, setConfirmation] = useState<Confirmation>(null);
  const [isReading, setIsReading] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const isConfirmingReset = confirmation?.kind === "reset";
  const confirmResetRef = useRef<HTMLButtonElement>(null);
  const resetTriggerRef = useRef<HTMLButtonElement>(null);
  const importTriggerRef = useRef<HTMLButtonElement>(null);
  const emptyTriggerRef = useRef<HTMLButtonElement>(null);
  const cancelEmptyRef = useRef<HTMLButtonElement>(null);
  const cancelImportRef = useRef<HTMLButtonElement>(null);
  const loadStoredTriggerRef = useRef<HTMLButtonElement>(null);
  const cancelLoadStoredRef = useRef<HTMLButtonElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const fileReaderRef = useRef<FileReader | null>(null);
  const hasPersistenceIssue = hydrated && persistenceStatus !== "saved";
  const storageDescription = persistenceStatus === "conflict"
    ? "另一标签页已保存不同版本。离开前请分别导出本页与存储版本。"
    : persistenceStatus === "recovery-needed"
      ? "本地快照无法读取，当前内容仅保留在内存。导出的本页内容不包含无法读取的原快照。"
      : persistenceStatus === "memory-only"
        ? "当前内容仅保留在内存，离开或刷新前请导出快照。"
        : "记录以明文保存在此浏览器，可离线编辑。清理站点数据前，请先同步或导出快照。";
  const displayedFeedback = feedback?.kind === "retry" && hasPersistenceIssue
      ? { tone: "error", message: persistenceStatus === "conflict"
        ? "另一标签页已保存不同版本，未覆盖存储内容。请先分别导出两份快照，再处理版本冲突。"
        : persistenceStatus === "recovery-needed"
        ? "仍无法恢复本地存储。请先下载原始快照，再导入可用副本或重置。"
        : "这次仍未保存成功。请保留当前页面，导出副本后再重试。" }
    : feedback;

  useEffect(() => {
    if (isConfirmingReset) confirmResetRef.current?.focus();
    if (confirmation?.kind === "import") cancelImportRef.current?.focus();
    if (confirmation?.kind === "empty") cancelEmptyRef.current?.focus();
    if (confirmation?.kind === "load-stored") cancelLoadStoredRef.current?.focus();
  }, [confirmation, isConfirmingReset]);

  useEffect(() => () => {
    const reader = fileReaderRef.current;
    fileReaderRef.current = null;
    reader?.abort();
  }, []);

  function exportSnapshot() {
    const exportedAt = new Date().toISOString();
    const snapshot = {
      version: 1 as const,
      exportedAt,
      inboxItems,
      projects,
      reminders,
      wardEncounters,
      calendarEvents,
      auditEvents,
      readingRecords,
      personalEntries,
    };

    try {
      downloadSnapshotText(JSON.stringify(snapshot, null, 2), getDownloadName(exportedAt));
      setFeedback({
        tone: "success",
        message: "JSON 快照已交给浏览器下载。请把文件保存在你自己管理的位置。",
      });
    } catch {
      setFeedback({
        tone: "error",
        message: "这次没有导出成功。请保留当前页面并重新尝试。",
      });
    }
  }

  function exportUnreadSnapshot() {
    try {
      const rawSnapshot = getUnreadSnapshot();
      if (rawSnapshot === null) throw new Error("Snapshot unavailable");
      downloadSnapshotText(rawSnapshot, `ophth-workbench-unread-snapshot-${getLocalIsoDate()}.json`);
      setFeedback({ tone: "success", message: "原始不可读快照已交给浏览器下载，内容保持原样。" });
    } catch {
      setFeedback({ tone: "error", message: "无法下载原始快照。请保留当前页面并重试。" });
    }
  }

  function retrySaving() {
    retryPersistence();
    setFeedback({ tone: "success", kind: "retry", message: "本地存储已恢复，当前记录已保存。" });
  }

  function exportStoredSnapshot() {
    const raw = getStoredSnapshot();
    if (raw === null) {
      setFeedback({ tone: "error", message: "存储版本无法读取或已被移除。请保留当前页面后重试。" });
      return;
    }
    try {
      downloadSnapshotText(raw, `ophth-workbench-stored-snapshot-${getLocalIsoDate()}.json`);
      setFeedback({ tone: "success", message: "浏览器中的存储版本已交给浏览器下载，内容保持原样。" });
    } catch {
      setFeedback({ tone: "error", message: "存储版本未能下载。请保留当前页面后重试。" });
    }
  }

  function cancelLoadStored() {
    setConfirmation(null);
    window.requestAnimationFrame(() => loadStoredTriggerRef.current?.focus());
  }

  function confirmLoadStored() {
    if (!loadStoredSnapshot()) {
      setFeedback({ tone: "error", message: "无法载入已保存版本，本页内容未改变。请保留当前页面，下载副本后重试。" });
      return;
    }
    setConfirmation(null);
    setFeedback({ tone: "success", message: "已载入浏览器中的已保存版本，本页未保存更改已放弃。" });
    window.requestAnimationFrame(() => importTriggerRef.current?.focus());
  }

  function cancelImport() {
    const reader = fileReaderRef.current;
    fileReaderRef.current = null;
    reader?.abort();
    setIsReading(false);
    setConfirmation(null);
    setImportError(null);
    window.requestAnimationFrame(() => importTriggerRef.current?.focus());
  }

  function readSnapshotFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    setConfirmation(null);
    setFeedback(null);
    setImportError(null);
    if (file.size > maxSnapshotBytes) {
      setImportError("文件超过 10 MB，未读取或替换任何数据。请选择较小的工作台 JSON 快照。");
      return;
    }

    const reader = new FileReader();
    fileReaderRef.current = reader;
    setIsReading(true);
    function finishReading() {
      fileReaderRef.current = null;
      setIsReading(false);
    }
    reader.onload = () => {
      if (fileReaderRef.current !== reader) return;
      try {
        const snapshot = typeof reader.result === "string" ? parseSnapshot(reader.result) : null;
        if (snapshot) {
          setConfirmation({ kind: "import", snapshot });
        } else {
          setImportError("文件不是有效的工作台快照，或包含不受支持的记录。当前数据未改变，请重新选择文件。");
        }
      } catch {
        setImportError("无法校验这个文件。当前数据未改变，请重新选择工作台 JSON 快照。");
      }
      finishReading();
    };
    reader.onerror = () => {
      if (fileReaderRef.current !== reader) return;
      finishReading();
      setImportError("无法读取这个文件。当前数据未改变，请重新选择文件再试。");
    };
    try {
      reader.readAsText(file);
    } catch {
      finishReading();
      setImportError("无法读取这个文件。当前数据未改变，请重新选择文件再试。");
    }
  }

  function confirmImport() {
    if (confirmation?.kind !== "import") return;
    if (!importSnapshot(confirmation.snapshot)) {
      setImportError("导入未保存到浏览器，当前数据和原快照未改变。请检查浏览器存储后重试，或取消导入。");
      return;
    }
    setImportError(null);
    setConfirmation(null);
    setFeedback({ tone: "success", message: "快照已导入并保存到当前浏览器，工作与学习记录已替换。" });
    window.requestAnimationFrame(() => importTriggerRef.current?.focus());
  }

  function cancelReset() {
    setConfirmation(null);
    window.requestAnimationFrame(() => resetTriggerRef.current?.focus());
  }

  function confirmReset() {
    if (!resetLocalData()) {
      setFeedback({ tone: "error", message: "重置未成功，当前页面内容和原快照均保持原样。请重试或取消重置。" });
      return;
    }
    setConfirmation(null);
    setFeedback({
      tone: "success",
      message: "本地数据已清空，可以开始使用。",
    });
    window.requestAnimationFrame(() => resetTriggerRef.current?.focus());
  }

  function cancelEmpty() {
    setConfirmation(null);
    window.requestAnimationFrame(() => emptyTriggerRef.current?.focus());
  }

  function confirmEmpty() {
    if (!importSnapshot({ version: 1, inboxItems: [], projects: [], reminders: [], wardEncounters: [], calendarEvents: [], auditEvents: [], readingRecords: [], personalEntries: [] })) {
      setFeedback({ tone: "error", message: "空白工作台未保存，当前数据保持原样。请重试。" });
      return;
    }
    setConfirmation(null);
    setFeedback({ tone: "success", message: "已开始空白工作台。工作记录和个人学习记录已清空，每日文献内容仍可阅读。" });
    window.requestAnimationFrame(() => emptyTriggerRef.current?.focus());
  }

  const counts = [
    { key: "inbox", label: "Inbox", module: "m-inbox", color: "sky-400", Icon: InboxMark, value: inboxItems.length },
    { key: "projects", label: "Projects", module: "m-proj", color: "indigo-400", Icon: ProjectMark, value: projects.length },
    { key: "ward", label: "Ward", module: "m-ward", color: "teal-400", Icon: WardMark, value: wardEncounters.length },
    { key: "calendar", label: "Calendar", module: "m-cal", color: "amber-400", Icon: CalendarMark, value: calendarEvents.length },
    { key: "todo", label: "Todo List", module: "m-todo", color: "leaf-400", Icon: TodoMark, value: reminders.length },
    { key: "reading", label: "学习记录", module: "m-learn", color: "violet-400", Icon: LearnMark, value: readingRecords.length },
    { key: "personal", label: "个人材料", module: "m-case", color: "coral-400", Icon: CaseMark, value: personalEntries.length },
  ];
  const total = counts.reduce((sum, item) => sum + item.value, 0);
  const statusPill = !hydrated ? "" : persistenceStatus === "conflict" || hasPersistenceIssue ? "warn" : "ok";

  return (
    <div className="page m-set">
      <header className="ph">
        <span className="mchip mchip-lg"><SettingsMark className="g" /></span>
        <div className="ph-t"><h1>设置</h1></div>
        <div className="ph-act">
          <button className="btn btn-primary" type="button" disabled={!hydrated} aria-busy={!hydrated} onClick={exportSnapshot}>
            <FileDown className="i" aria-hidden="true" />{!hydrated ? <span className="vh">正在读取本地数据</span> : null}导出 JSON 快照
          </button>
        </div>
      </header>

      <div className="grid">
        <SyncSettings />

        <section className="w s12" aria-labelledby="local-storage-title">
          <header className="w-h">
            <span className="mchip"><Database className="i" aria-hidden="true" /></span>
            <h2 id="local-storage-title">本机数据</h2>
            <span className="sp" />
            <span className={`pill dot${statusPill ? ` ${statusPill}` : ""}`}>
              {!hydrated ? "正在读取" : persistenceStatus === "conflict" ? "存在不同版本" : hasPersistenceIssue ? "仅保留在内存" : "本地存储正常"}
            </span>
          </header>
          {hydrated ? <p className="sub" role="note">{storageDescription}</p> : null}
          {hydrated && total > 0 ? (
            <div className="mix" role="img" aria-label={`本机共 ${total} 条：${counts.map((item) => `${item.label} ${item.value}`).join("、")}`}>
              {counts.filter((item) => item.value > 0).map((item) => <i key={item.key} style={{ flex: item.value, background: `var(--${item.color})` }} />)}
            </div>
          ) : null}
          <dl className="tiles" aria-label="当前本地记录数量">
            {counts.map(({ key, label, module, Icon, value }) => (
              <div className={`tile ${module}`} key={key}>
                <dt className="k"><Icon className="g" />{label}</dt>
                <dd><b>{hydrated ? <Roll value={value} /> : "—"}</b></dd>
              </div>
            ))}
          </dl>
        </section>

        <section className="w s6" aria-labelledby="snapshot-import-title">
          <header className="w-h"><span className="mchip"><FileUp className="i" aria-hidden="true" /></span><h2 id="snapshot-import-title">从快照恢复</h2></header>
          <div className="drop">
            <p className="sub" id="snapshot-import-description">最大 10 MB。在本机校验，确认导入后替换记录并暂停同步。</p>
            <button
              ref={importTriggerRef}
              className="btn btn-line"
              type="button"
              aria-describedby="snapshot-import-description"
              disabled={!hydrated || isReading}
              aria-busy={isReading}
              onClick={() => {
                setConfirmation(null);
                setImportError(null);
                fileInputRef.current?.click();
              }}
            >
              {isReading ? <span className="spin" aria-hidden="true"><RefreshCcw className="i" /></span> : <Upload className="i" aria-hidden="true" />}
              {isReading ? "正在本机校验快照" : "选择 JSON 快照"}
            </button>
          </div>
          {isReading ? <button className="btn btn-sm btn-ghost" type="button" onClick={cancelImport}>取消读取</button> : null}
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            aria-label="选择工作台 JSON 快照"
            aria-describedby="snapshot-import-description"
            hidden
            disabled={!hydrated || isReading}
            onChange={readSnapshotFile}
          />
          {hasPersistenceIssue ? (
            <div className="st-recovery">
              {persistenceStatus === "conflict" ? (
                <>
                  <p className="sub">页面顶部的“导出 JSON 快照”保存本页内容；“下载存储版本”保存浏览器当前存储的另一份内容。</p>
                  <div className="r">
                    <button className="btn btn-sm btn-line" type="button" onClick={exportStoredSnapshot}><Download className="i" aria-hidden="true" />下载存储版本</button>
                    <button ref={loadStoredTriggerRef} className="btn btn-sm btn-ghost" type="button" disabled={isReading} onClick={() => {
                      setFeedback(null);
                      setImportError(null);
                      setConfirmation({ kind: "load-stored" });
                    }}>载入已保存版本</button>
                  </div>
                </>
              ) : null}
              {persistenceStatus === "recovery-needed" ? (
                <>
                  <p className="sub">原始不可读快照仍保留在浏览器中。可先下载原文留存；页面顶部的导出仅包含当前内存记录。</p>
                  <div className="r"><button className="btn btn-sm btn-line" type="button" onClick={exportUnreadSnapshot}><Download className="i" aria-hidden="true" />下载原始不可读快照</button></div>
                </>
              ) : null}
              {persistenceStatus !== "conflict" ? <div className="r"><button className="btn btn-sm btn-ghost" type="button" onClick={retrySaving}>
                {persistenceStatus === "recovery-needed" ? "重试读取本地快照" : "重试保存当前记录"}
              </button></div> : null}
            </div>
          ) : null}
          {confirmation?.kind === "load-stored" ? (
            <div className="st-confirm" role="group" aria-labelledby="load-stored-confirmation-title" onKeyDown={(event) => {
              if (event.key === "Escape") cancelLoadStored();
            }}>
              <strong id="load-stored-confirmation-title">确认放弃本页更改并载入已保存版本？</strong>
              <p>会读取浏览器当前保存的版本，并替换本页内容。尚未保存的本页更改无法撤销，请先导出需要保留的快照。如果另一标签页已清空数据，将显示空白工作台。</p>
              <div className="r">
                <button ref={cancelLoadStoredRef} className="btn btn-sm btn-line" type="button" onClick={cancelLoadStored}>保留本页更改</button>
                <button className="btn btn-sm btn-danger-solid" type="button" onClick={confirmLoadStored}>确认载入已保存版本</button>
              </div>
            </div>
          ) : null}
          {confirmation?.kind === "import" ? (
            <div className="st-confirm" role="group" aria-labelledby="import-confirmation-title" onKeyDown={(event) => {
              if (event.key === "Escape") cancelImport();
            }}>
              <strong id="import-confirmation-title">校验通过，确认替换当前数据？</strong>
              <dl className="st-counts" aria-label="待导入记录数量">
                <div><dt>Inbox</dt><dd>{confirmation.snapshot.inboxItems.length}</dd></div>
                <div><dt>Projects</dt><dd>{confirmation.snapshot.projects.length}</dd></div>
                <div><dt>Ward</dt><dd>{confirmation.snapshot.wardEncounters.length}</dd></div>
                <div><dt>Calendar</dt><dd>{confirmation.snapshot.calendarEvents.length}</dd></div>
                <div><dt>Todo List</dt><dd>{confirmation.snapshot.reminders.length}</dd></div>
                <div><dt>学习记录</dt><dd>{confirmation.snapshot.readingRecords.length}</dd></div>
                <div><dt>个人材料</dt><dd>{confirmation.snapshot.personalEntries.length}</dd></div>
              </dl>
              <p>导入会完整替换工作记录、个人材料、学习进度、收藏、笔记、自测与 Ward 操作记录。旧版快照不含个人材料或学习记录时，对应部分会清空。操作没有应用内撤销；如需保留当前记录，请先导出快照。</p>
              {persistenceStatus === "recovery-needed" ? <p>确认导入还会覆盖原始不可读快照，请先下载原文留存。</p> : null}
              {persistenceStatus === "conflict" ? <p>确认导入也会替换另一标签页保存的存储版本，请先下载需要保留的副本。</p> : null}
              <div className="r">
                <button ref={cancelImportRef} className="btn btn-sm btn-line" type="button" onClick={cancelImport}>取消导入</button>
                <button className="btn btn-sm btn-danger-solid" type="button" onClick={confirmImport}>确认替换并导入</button>
              </div>
            </div>
          ) : null}
          {importError ? <p className="field-error" role="alert">{importError}</p> : null}
        </section>

        <section className="w s6 danger-zone" aria-labelledby="reset-title">
          <header className="w-h"><span className="mchip st-danger-chip"><RotateCcw className="i" aria-hidden="true" /></span><h2 id="reset-title">重置本地数据</h2></header>
          <p className="sub">清空本机工作与学习记录后，同步会暂停，每日文献仍可阅读。此操作无法撤销，请先导出快照。</p>
          {confirmation?.kind === "empty" ? (
            <div className="st-confirm" role="group" aria-labelledby="empty-confirmation-title" onKeyDown={(event) => { if (event.key === "Escape") cancelEmpty(); }}>
              <strong id="empty-confirmation-title">确认清空记录并开始使用？</strong>
              <p>将清空全部工作记录、{personalEntries.length} 篇个人材料、{readingRecords.length} 条学习记录与 Ward 操作记录。操作没有应用内撤销，请先导出需要保留的数据。</p>
              {persistenceStatus === "recovery-needed" ? <p>确认后也会覆盖原始不可读快照；如需保留，请先下载原文。</p> : null}
              {persistenceStatus === "conflict" ? <p>确认后也会清空另一标签页保存的存储版本。</p> : null}
              <div className="r">
                <button ref={cancelEmptyRef} className="btn btn-sm btn-line" type="button" onClick={cancelEmpty}>取消清空</button>
                <button className="btn btn-sm btn-danger-solid" type="button" onClick={confirmEmpty}>确认开始空白工作台</button>
              </div>
            </div>
          ) : null}
          {isConfirmingReset ? (
            <div id="reset-confirmation" className="st-confirm" role="group" aria-labelledby="reset-confirmation-title" onKeyDown={(event) => { if (event.key === "Escape") cancelReset(); }}>
              <strong id="reset-confirmation-title">确认覆盖当前本地数据？</strong>
              <p>
                将替换 {projects.length} 个 Projects、{inboxItems.length} 条 Inbox、{wardEncounters.length} 条 Ward、{calendarEvents.length} 条 Calendar 和 {reminders.length} 条 Todo List 记录，同时清空 {readingRecords.length} 条学习记录、{personalEntries.length} 篇个人材料及 {auditEvents.length} 条 Ward 操作记录。
              </p>
              {persistenceStatus === "recovery-needed" ? <p>重置还会删除当前无法读取的原快照；当前页面导出的 JSON 不包含该原快照。</p> : null}
              <div className="r">
                <button className="btn btn-sm btn-line" type="button" onClick={cancelReset}>取消</button>
                <button ref={confirmResetRef} className="btn btn-sm btn-danger-solid" type="button" onClick={confirmReset}>确认重置本地数据</button>
              </div>
            </div>
          ) : null}
          <div className="w-foot st-reset-foot">
            {confirmation?.kind !== "empty" ? (
              <button ref={emptyTriggerRef} className="btn btn-sm btn-line" type="button" disabled={!hydrated || isReading} onClick={() => { setFeedback(null); setImportError(null); setConfirmation({ kind: "empty" }); }}>开始空白工作台</button>
            ) : null}
            {!isConfirmingReset ? (
              <button
                ref={resetTriggerRef}
                className="btn btn-sm btn-danger st-reset"
                type="button"
                aria-expanded="false"
                aria-controls="reset-confirmation"
                disabled={!hydrated || isReading}
                onClick={() => {
                  setImportError(null);
                  setFeedback(null);
                  setConfirmation({ kind: "reset" });
                }}
              >
                <Trash2 className="i" aria-hidden="true" />清空本地数据
              </button>
            ) : null}
          </div>
        </section>

        <div className={`st-feedback s12${displayedFeedback?.tone === "error" ? " is-error" : ""}`} role="status" aria-live="polite">
          {displayedFeedback?.message ?? ""}
        </div>

        <AppearanceSettings />
      </div>
    </div>
  );
}
