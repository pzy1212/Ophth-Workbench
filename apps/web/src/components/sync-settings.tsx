"use client";

import { ArrowRight, Check, Download, RefreshCcw, ShieldCheck, Upload } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";

import { useSync } from "@/components/sync-provider";
import { getLocalIsoDate } from "@/lib/format";
import { downloadJsonText } from "@/lib/json-download";
import { canonicalSnapshot, toSyncPayload, type SyncPayload } from "@/lib/sync-contract";
import type { SyncPhase } from "@/lib/sync-client";
import { useWorkbench } from "@/lib/workbench-store";


const phaseLabels: Record<SyncPhase, string> = {
  disabled: "正在检查", unconfigured: "未配置", "signed-out": "待登录", unlinked: "待选择数据",
  syncing: "同步中", current: "已同步", pending: "等待同步", offline: "离线", conflict: "版本冲突", error: "需要处理",
};

const phaseDescriptions: Partial<Record<SyncPhase, string>> = {
  unconfigured: "启用 Linux 主机上的私人服务后即可同步。",
  unlinked: "核对两边的记录，再选择同步起点。",
  offline: "可继续在本机编辑，重连后会核对修改。",
  conflict: "请先下载两份快照，再选择要保留的版本。",
};

const localPhaseLabels: Record<SyncPhase, string> = {
  disabled: "正在读取", unconfigured: "暂未就绪", "signed-out": "需要重试", unlinked: "正在准备",
  syncing: "保存中", current: "已保存", pending: "等待保存", offline: "暂时离线", conflict: "选择记录", error: "保存未完成",
};

const localPhaseDescriptions: Partial<Record<SyncPhase, string>> = {
  unconfigured: "当前页面仍可继续编辑。",
  offline: "可继续编辑，连接恢复后会自动重试。",
  conflict: "请核对当前页面与已保存的记录，选择要保留的版本。",
};

const countFields = [
  ["projects", "项目"], ["reminders", "待办"], ["calendarEvents", "日程"], ["inboxItems", "收集记录"],
  ["wardEncounters", "Ward 记录"], ["personalEntries", "个人材料"], ["readingRecords", "学习记录"], ["auditEvents", "Ward 操作记录"],
] as const;

type Direction = "local" | "remote";
type Confirmation = {
  direction: Direction;
  kind: "connect" | "conflict";
  localSignature: string;
  remoteSignature: string;
};
type Feedback = { tone: "success" | "error"; message: string } | null;

export function syncPhaseLabel(phase: SyncPhase, localAccess = false) {
  return (localAccess ? localPhaseLabels : phaseLabels)[phase];
}

export function syncPhaseDescription(phase: SyncPhase, localAccess = false) {
  return (localAccess ? localPhaseDescriptions : phaseDescriptions)[phase];
}

export function syncPhaseTone(phase: SyncPhase): "neutral" | "info" | "success" | "warning" {
  if (phase === "current") return "success";
  if (phase === "conflict" || phase === "error" || phase === "offline") return "warning";
  if (phase === "syncing" || phase === "pending" || phase === "unlinked") return "info";
  return "neutral";
}

function formatTimestamp(value: string | null | undefined) {
  if (!value || Number.isNaN(Date.parse(value))) return "尚无记录";
  return new Intl.DateTimeFormat("zh-CN", {
    month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Shanghai",
  }).format(new Date(value));
}

export function SyncSettings() {
  const sync = useSync();
  const workbench = useWorkbench();
  const localSnapshot: SyncPayload = {
    version: 1,
    inboxItems: [...workbench.inboxItems], projects: [...workbench.projects], reminders: [...workbench.reminders],
    wardEncounters: [...workbench.wardEncounters], calendarEvents: [...workbench.calendarEvents],
    readingRecords: [...workbench.readingRecords], personalEntries: [...workbench.personalEntries], auditEvents: [...workbench.auditEvents],
  };
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState<"sign-in" | "refresh" | "sign-out" | "confirm" | null>(null);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const refreshRef = useRef<HTMLButtonElement>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const remote = sync.remote;
  const remoteSnapshot = remote?.snapshot ?? null;
  const remoteSignature = remote ? `${remote.serverId}:${remote.revision}:${remote.contentHash}` : "";
  const localSignature = canonicalSnapshot(localSnapshot);
  const isBusy = busy !== null || sync.phase === "syncing";
  const localAccess = sync.localAccess === true;
  const needsChoice = sync.authenticated && (sync.phase === "conflict" || (!localAccess && sync.phase === "unlinked"));
  const localReady = workbench.hydrated && workbench.persistenceStatus === "saved";
  const confirmationChanged = confirmation !== null && (
    confirmation.localSignature !== localSignature || confirmation.remoteSignature !== remoteSignature ||
    (confirmation.kind === "conflict" ? sync.phase !== "conflict" : sync.phase !== "unlinked")
  );
  const backupFailed = !!sync.backup?.lastErrorAt && (!sync.backup.lastSuccessAt || Date.parse(sync.backup.lastErrorAt) > Date.parse(sync.backup.lastSuccessAt));

  useEffect(() => {
    if (confirmation) cancelRef.current?.focus();
  }, [confirmation]);

  function cancelConfirmation() {
    setConfirmation(null);
    window.requestAnimationFrame(() => triggerRef.current?.focus());
  }

  async function run(action: "refresh" | "sign-out", task: () => Promise<boolean>) {
    setBusy(action);
    setFeedback(null);
    if (action === "sign-out") {
      setPassword("");
      setConfirmation(null);
    }
    try {
      if (!await task()) setFeedback({ tone: "error", message: localAccess ? "操作尚未完成，请核对保存状态后重试。" : "操作尚未完成，请核对同步状态后重试。" });
    } catch {
      setFeedback({ tone: "error", message: "操作尚未完成，请稍后重试。" });
    } finally {
      setBusy(null);
    }
  }

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!password || isBusy) return;
    const submittedPassword = password;
    setPassword("");
    setFeedback(null);
    setBusy("sign-in");
    try {
      if (!await sync.signIn(submittedPassword)) setFeedback({ tone: "error", message: "登录未完成，请重新输入服务密码后重试。" });
    } catch {
      setFeedback({ tone: "error", message: "无法登录当前服务，请稍后重试。" });
    } finally {
      setBusy(null);
    }
  }

  function preview(direction: Direction, trigger: HTMLButtonElement) {
    if (!remote || !needsChoice || !localReady) return;
    triggerRef.current = trigger;
    setFeedback(null);
    setConfirmation({ direction, kind: sync.phase === "conflict" ? "conflict" : "connect", localSignature, remoteSignature });
  }

  async function confirm() {
    if (!confirmation || isBusy || !localReady) return;
    if (confirmationChanged) {
      setFeedback({ tone: "error", message: "预览后数据已有变化，请取消后重新选择版本。" });
      return;
    }
    setBusy("confirm");
    setFeedback(null);
    try {
      const completed = confirmation.kind === "conflict"
        ? await sync.resolveConflict(confirmation.direction)
        : await sync.connect(confirmation.direction);
      if (completed) {
        setConfirmation(null);
        window.requestAnimationFrame(() => refreshRef.current?.focus());
      }
      else setFeedback({ tone: "error", message: localAccess ? "记录尚未保存，请核对当前版本后重试。" : "这次同步未完成，请核对当前版本后重试。" });
    } catch {
      setFeedback({ tone: "error", message: localAccess ? "记录尚未保存，请稍后重试。" : "这次同步未完成，请稍后重试。" });
    } finally {
      setBusy(null);
    }
  }

  function download(direction: Direction) {
    const snapshot = direction === "local" ? localSnapshot : remoteSnapshot;
    if (!snapshot || (direction === "local" && !workbench.hydrated)) return;
    try {
      downloadJsonText(JSON.stringify(toSyncPayload(snapshot), null, 2), `ophth-workbench-${direction}-${getLocalIsoDate()}.json`);
      setFeedback({ tone: "success", message: localAccess ? `${direction === "local" ? "当前页面记录" : "已保存记录"}已交给浏览器下载。` : `${direction === "local" ? "本机" : "服务器"}快照已交给浏览器下载。` });
    } catch {
      setFeedback({ tone: "error", message: "快照下载未成功，请保留当前页面后重试。" });
    }
  }

  const errorMessage = sync.lastError ?? (feedback?.tone === "error" ? feedback.message : null);

  const tone = syncPhaseTone(sync.phase);
  const pillTone = tone === "success" ? "ok" : tone === "warning" ? "warn" : tone === "info" ? "info" : "";
  const maxCount = Math.max(1, ...countFields.map(([field]) => Math.max(localSnapshot[field].length, remoteSnapshot ? remoteSnapshot[field].length : 0)));
  const countModules: Record<(typeof countFields)[number][0], string> = {
    projects: "m-proj", reminders: "m-todo", calendarEvents: "m-cal", inboxItems: "m-inbox", wardEncounters: "m-ward",
    personalEntries: "m-case", readingRecords: "m-learn", auditEvents: "m-set",
  };

  const phaseDescription = syncPhaseDescription(sync.phase, localAccess);
  return (
    <>
      <section className="w s8 sync-panel" aria-labelledby="sync-settings-title">
        <header className="w-h">
          <span className="mchip"><RefreshCcw className="i" aria-hidden="true" /></span>
          <h2 id="sync-settings-title">{localAccess ? "本机保存与备份" : "私人服务器同步"}</h2>
          <span className="sp" />
          <span className={`pill dot lg${pillTone ? ` ${pillTone}` : ""}`} aria-live="polite">
            {sync.phase === "current" ? <Check className="i" aria-hidden="true" /> : null}{syncPhaseLabel(sync.phase, localAccess)}
          </span>
        </header>
        {phaseDescription ? <p className="sub">{phaseDescription}</p> : null}

        {!localAccess && sync.configured && !sync.authenticated ? (
          <form className="sync-signin" onSubmit={(event) => { void signIn(event); }}>
            <label htmlFor="sync-password">服务密码</label>
            <div className="sync-signin-row">
              <input className="input" id="sync-password" type="password" autoComplete="current-password" value={password} disabled={isBusy}
                onChange={(event) => setPassword(event.target.value)} required />
              <button className="btn btn-primary" type="submit" disabled={!password || isBusy} aria-busy={busy === "sign-in"}>
                {busy === "sign-in" ? <span className="vh">正在登录</span> : null}登录私人服务
              </button>
            </div>
          </form>
        ) : null}

        {sync.authenticated || localAccess ? (
          <>
            <div className="facts">
              <div>数据来源<b>{localAccess ? "本机工作台" : sync.phase === "unlinked" ? "当前浏览器，尚未连接" : "当前浏览器与私人服务器"}</b></div>
              <div>{localAccess ? "最近自动保存" : "上次同步确认"}<b className={sync.lastSyncedAt ? undefined : "muted"}>{formatTimestamp(sync.lastSyncedAt)}</b></div>
              {!localAccess ? <>
                <div>服务器版本<b className={remote && remote.revision > 0 ? undefined : "muted"}>{remote ? remote.revision === 0 ? "尚无数据" : `第 ${remote.revision} 版` : "尚未读取"}</b></div>
                <div>服务器更新时间<b className={remote?.updatedAt ? undefined : "muted"}>{formatTimestamp(remote?.updatedAt)}</b></div>
              </> : null}
            </div>

            {needsChoice && remote ? (
              <>
                <div className="cmp">
                  <div className="cmp-h" aria-hidden="true"><span>记录</span><span className="cmp-k"><i className="loc" />{localAccess ? "当前页面" : "本机"}</span><span className="cmp-k"><i className="srv" />{localAccess ? "已保存记录" : "服务器"}</span></div>
                  <div className="pairs" role="table" aria-label={localAccess ? "记录数量比较" : "本机与服务器记录数"}>
                    <div className="vh" role="row"><span role="columnheader">记录</span><span role="columnheader">{localAccess ? "当前页面" : "本机"}</span><span role="columnheader">{localAccess ? "已保存记录" : "服务器"}</span></div>
                    {countFields.map(([field, label]) => {
                      const local = workbench.hydrated ? localSnapshot[field].length : null;
                      const server = remoteSnapshot ? remoteSnapshot[field].length : null;
                      return (
                        <div className={`pair ${countModules[field]}`} role="row" key={field}>
                          <span role="rowheader">{label}</span>
                          <span className="bars" aria-hidden="true">
                            <i className={local ? undefined : "zero"} style={local ? { width: `${(local / maxCount) * 100}%` } : undefined} />
                            {server !== null ? <i className={server ? "srv-v" : "zero"} style={server ? { width: `${(server / maxCount) * 100}%` } : undefined} /> : <i className="srv" />}
                          </span>
                          <span className="v"><span role="cell"><b>{local ?? "—"}</b></span><span aria-hidden="true"> / </span><span role="cell">{server ?? "—"}</span></span>
                        </div>
                      );
                    })}
                  </div>
                  {!remoteSnapshot ? <p className="sub" id="sync-remote-empty">{localAccess ? "尚无已保存记录" : "服务器尚无快照"}</p> : null}
                </div>
                <div className="choice">
                  <button className={`choice-b${confirmation?.direction === "local" ? " is-picked" : ""}`} type="button" disabled={isBusy || !localReady} onClick={(event) => preview("local", event.currentTarget)}>
                    <span className="mchip m-home"><Upload className="i" aria-hidden="true" /></span>
                    <span><b>{localAccess ? "保留当前页面记录" : sync.phase === "conflict" ? "使用本机版本" : "以本机数据开始同步"}</b></span>
                    <ArrowRight className="i" aria-hidden="true" />
                  </button>
                  <button className={`choice-b${confirmation?.direction === "remote" ? " is-picked" : ""}`} type="button" disabled={isBusy || !localReady || !remoteSnapshot} aria-describedby={!remoteSnapshot ? "sync-remote-empty" : undefined} onClick={(event) => preview("remote", event.currentTarget)}>
                    <span className="mchip m-home"><Download className="i" aria-hidden="true" /></span>
                    <span><b>{localAccess ? "使用已保存记录" : sync.phase === "conflict" ? "使用服务器版本" : "从服务器载入并同步"}</b></span>
                    {remoteSnapshot ? <ArrowRight className="i" aria-hidden="true" /> : null}
                  </button>
                </div>
                {!localReady && workbench.hydrated ? <p className="sub">{localAccess ? "请先处理下方的浏览器保存问题，再选择记录。" : "请先处理下方的本机存储问题，再选择同步数据。"}</p> : null}
                <div className="w-foot sync-downloads">
                  <span className="links">
                    <button className="btn btn-sm btn-ghost" type="button" disabled={!workbench.hydrated} onClick={() => download("local")}><Download className="i" aria-hidden="true" />{localAccess ? "下载当前页面记录" : "下载本机快照"}</button>
                    <button className="btn btn-sm btn-ghost" type="button" disabled={!remoteSnapshot} onClick={() => download("remote")}><Download className="i" aria-hidden="true" />{localAccess ? "下载已保存记录" : "下载服务器快照"}</button>
                  </span>
                </div>
              </>
            ) : null}

            {confirmation ? (
              <div className="sync-confirm" role="region" aria-labelledby="sync-confirmation-title"
                onKeyDown={(event) => { if (event.key === "Escape" && !isBusy) { event.preventDefault(); cancelConfirmation(); } }}>
                <h3 id="sync-confirmation-title">{localAccess ? confirmation.direction === "remote" ? "确认载入已保存记录" : "确认替换已保存记录" : confirmation.direction === "remote" ? "确认替换本机数据" : remoteSnapshot ? "确认替换服务器数据" : "确认建立同步"}</h3>
                <p>{localAccess ? confirmation.direction === "remote"
                  ? "已保存记录将替换当前页面中的全部工作与学习记录。可先下载当前页面记录留存。"
                  : "当前页面的全部工作与学习记录将成为后续使用的版本。可先下载已保存记录留存。"
                  : confirmation.direction === "remote"
                  ? "服务器快照将替换此浏览器的全部工作与学习记录。请先下载本机快照，保留当前内容。"
                  : remoteSnapshot
                    ? "本机快照将替换服务器的全部工作与学习记录，并同步到其他已连接设备。请先下载服务器快照。"
                    : "将当前浏览器中的全部工作与学习记录保存到私人服务器，包括 Ward 记录。后续修改会自动同步。"}</p>
                {confirmationChanged && !isBusy ? <p className="field-error">预览后数据已有变化，请取消后重新选择版本。</p> : null}
                <div className="r">
                  <button ref={cancelRef} className="btn btn-sm btn-line" type="button" disabled={isBusy} onClick={cancelConfirmation}>取消</button>
                  <button className="btn btn-sm btn-primary" type="button" disabled={isBusy || !localReady || confirmationChanged} aria-busy={busy === "confirm"} onClick={() => { void confirm(); }}>
                    {busy === "confirm" ? <span className="vh">{localAccess ? "正在保存" : "正在确认同步"}</span> : null}
                    {localAccess ? confirmation.direction === "remote" ? "确认使用已保存记录" : "确认保留当前页面记录" : confirmation.direction === "remote" ? "确认载入服务器版本" : remoteSnapshot ? "确认使用本机版本" : "确认开始同步"}
                  </button>
                </div>
              </div>
            ) : null}
          </>
        ) : null}
        {errorMessage ? <p className="field-error" role="alert">{errorMessage}</p> : feedback?.tone === "success" ? <p className="sync-note" role="status">{feedback.message}</p> : null}
      </section>

      <section className="w s4 m-todo" aria-labelledby="sync-backup-title">
        <header className="w-h">
          <span className="mchip"><ShieldCheck className="i" aria-hidden="true" /></span>
          <h2 id="sync-backup-title">{localAccess ? "自动备份" : "服务器自动备份"}</h2>
          <span className="sp" />
          {backupFailed ? <span className="pill warn dot">最近备份未成功</span> : sync.backup?.lastSuccessAt ? <span className="pill ok dot">已有备份</span> : null}
        </header>
        {sync.authenticated || localAccess ? (
          <>
            <ol className="ms">
              <li>最近成功备份<b>{formatTimestamp(sync.backup?.lastSuccessAt)}</b></li>
              <li>最近恢复验证<b>{formatTimestamp(sync.backup?.lastRestoreCheckAt)}</b></li>
            </ol>
            <p className="sub">{sync.backup ? localAccess ? "备份自动保存在这台电脑。" : "备份保存在 Linux 主机。另存到其他介质的副本可用于主机故障后的恢复。" : "尚未读取备份状态，请刷新后查看。"}</p>
          </>
        ) : <p className="sub">{sync.configured ? "登录私人服务后显示备份与恢复验证时间。" : "启用私人服务后显示备份状态。"}</p>}
        <div className="w-foot sync-actions">
          <button ref={refreshRef} className="btn btn-sm btn-line" type="button" disabled={isBusy} aria-busy={busy === "refresh"} onClick={() => { void run("refresh", sync.refresh); }}>
            <RefreshCcw className={`i${busy === "refresh" ? " spin-i" : ""}`} aria-hidden="true" />
            {busy === "refresh" ? <span className="vh">{localAccess ? "正在检查保存状态" : "正在检查同步"}</span> : null}
            {sync.phase === "offline" || sync.phase === "error" || (localAccess && sync.phase === "signed-out") ? localAccess ? "重试保存" : "重试连接" : "刷新状态"}
          </button>
          {!localAccess && sync.authenticated ? <button className="btn btn-sm btn-ghost" type="button" disabled={isBusy} onClick={() => { void run("sign-out", sync.signOut); }}>退出登录</button> : null}
        </div>
      </section>
    </>
  );
}
