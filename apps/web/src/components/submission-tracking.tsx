"use client";

import { projectStatusLabels, type Project, type ProjectStatus } from "@ophth-workbench/shared";
import { Check, ChevronDown, ChevronUp, Link2, Plus, RefreshCw, Search, Sparkles, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState, useSyncExternalStore, type FormEvent } from "react";

import {
  cleanSnappDetailUrl,
  findJournalPreset,
  JOURNAL_PRESETS,
  parseSmartSubmissionInput,
  PLATFORM_LABELS,
  resolvePortalFromUrl,
  type JournalPreset,
} from "../../../../scripts/submissions/catalog.mjs";
import { useSync } from "@/components/sync-provider";
import { SubmissionRemoteLogin } from "@/components/submission-remote-login";
import { daysBetween, getLocalIsoDate } from "@/lib/format";
import {
  isSubmissionsResponse,
  submissionErrorLabels,
  submissionStatusLabels,
  type DiscoveredSubmission,
  type SubmissionAction,
  type SubmissionPlatform,
  type SubmissionProvider,
  type SubmissionProviderId,
  type SubmissionRecord,
  type SubmissionsResponse,
  type SubmissionStatus,
} from "@/lib/submissions-contract";
import { useWorkbenchDate } from "@/lib/use-workbench-date";
import { useWorkbench } from "@/lib/workbench-store";

type TrackingState = {
  data: SubmissionsResponse | null;
  loading: boolean;
  pending: boolean;
  error: string | null;
  notice: string | null;
};

const initialState: TrackingState = { data: null, loading: true, pending: false, error: null, notice: null };
const endpoint = "/api/sync/submissions";
const connectionLabels: Record<SubmissionProvider["connectionState"], string> = {
  disconnected: "尚未连接", login_required: "需要登录", connecting: "正在连接", connected: "已连接", error: "检查未完成",
};
const projectStage: Partial<Record<SubmissionStatus, ProjectStatus>> = {
  submitted: "submitted", "technical-check": "submitted", "with-editor": "submitted",
  "reviewer-invited": "submitted", "under-review": "under-review", "reviews-received": "under-review",
  "decision-pending": "under-review", "revision-requested": "revision", "revision-submitted": "submitted",
  accepted: "accepted", published: "published",
};

function errorMessage(code: unknown, remoteLogin = false) {
  if (remoteLogin && code === "login_required") return "请在投稿跟踪中点击「远程登录」。";
  return typeof code === "string" && Object.hasOwn(submissionErrorLabels, code)
    ? submissionErrorLabels[code as keyof typeof submissionErrorLabels]
    : "暂时无法完成，请稍后重试。";
}

function timestamp(value: string | null) {
  if (!value) return "尚无记录";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "日期不可用" : new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false,
  }).format(date);
}

function statusPill(status: SubmissionStatus) {
  if (["accepted", "published"].includes(status)) return "ok";
  if (["revision-requested", "rejected", "withdrawn"].includes(status)) return "warn";
  return status === "unknown" ? "" : "info";
}

function normalizeMatchText(value: string | null | undefined) {
  return (value ?? "").normalize("NFKC").toLowerCase().replace(/\s+/gu, " ").trim();
}

function providerMonogram(provider: Pick<SubmissionProvider, "id" | "label">) {
  if (provider.id === "bmmb" || provider.label === "Springer Nature") return "SN";
  const words = provider.label.trim().split(/\s+/u).filter(Boolean);
  if (words.length === 1) return words[0]!.slice(0, 4).toUpperCase();
  return words.map((word) => word[0] ?? "").join("").slice(0, 4).toUpperCase();
}

function recordJournalBadge(record: Pick<SubmissionRecord, "provider" | "journalName">, providers?: readonly SubmissionProvider[]) {
  if (record.journalName?.trim()) return record.journalName.trim();
  const provider = providers?.find((item) => item.id === record.provider);
  return provider?.label ?? record.provider.toUpperCase();
}

/* 看板的列：编辑处理 → 审稿中 → 返修 → 已接收；拒稿、撤稿、未读取的放在“其他”。 */
export const submissionColumns = [
  { key: "editor", label: "编辑处理", statuses: ["submitted", "technical-check", "with-editor", "reviewer-invited", "revision-submitted"], dot: { background: "var(--info-100)", boxShadow: "inset 0 0 0 1.5px var(--info-500)" }, pipe: "var(--info-100)" },
  { key: "review", label: "审稿中", statuses: ["under-review", "reviews-received", "decision-pending"], dot: { background: "var(--info-500)" }, pipe: "var(--info-500)" },
  { key: "revision", label: "返修", statuses: ["revision-requested"], dot: { background: "var(--amber-500)" }, pipe: "var(--amber-500)" },
  { key: "accepted", label: "已接收", statuses: ["accepted", "published"], dot: { background: "var(--leaf-500)" }, pipe: "var(--leaf-500)" },
  { key: "other", label: "其他", statuses: ["rejected", "withdrawn", "unknown"], dot: { background: "var(--slate-400)" }, pipe: "var(--slate-400)" },
] as const;

export function submissionColumn(status: SubmissionStatus) {
  return submissionColumns.find((column) => (column.statuses as readonly string[]).includes(status)) ?? submissionColumns[4];
}

function SubmissionPill({ record }: { record: SubmissionRecord }) {
  const tone = record.enabled ? statusPill(record.status) : "";
  return (
    <span className={`pill${tone ? ` ${tone}` : ""}`}>
      {record.enabled && ["accepted", "published"].includes(record.status) ? <Check className="i" aria-hidden="true" /> : null}
      {record.enabled ? submissionStatusLabels[record.status] : "tracking paused"}
    </span>
  );
}

/* 研究阶段：把 15 个项目状态归到 5 段。 */
export const projectPhases = [
  { label: "准备", statuses: ["idea", "protocol", "ethics"] },
  { label: "数据", statuses: ["data-collection", "cleaning", "analysis"] },
  { label: "写作", statuses: ["drafting", "coauthor-review"] },
  { label: "投稿", statuses: ["submission-ready", "submitted", "under-review", "revision"] },
  { label: "发表", statuses: ["accepted", "proof", "published"] },
] as const;

export function projectPhase(status: ProjectStatus) {
  const index = projectPhases.findIndex((phase) => (phase.statuses as readonly string[]).includes(status));
  const phase = projectPhases[Math.max(0, index)]!;
  const within = (phase.statuses as readonly string[]).indexOf(status);
  return { index: Math.max(0, index), label: phase.label, fill: (within + 1) / phase.statuses.length };
}

export function sectionBlockClass(status: Project["sections"][number]["status"]) {
  return status === "final" ? "b-final" : status === "internal-review" ? "b-review" : status === "draft" ? "b-draft" : status === "blocked" ? "b-blocked" : undefined;
}

export function sectionSummary(project: Project) {
  const counts = { final: 0, review: 0, draft: 0, blocked: 0, empty: 0 };
  project.sections.forEach((section) => {
    if (section.status === "final") counts.final += 1;
    else if (section.status === "internal-review") counts.review += 1;
    else if (section.status === "draft") counts.draft += 1;
    else if (section.status === "blocked") counts.blocked += 1;
    else counts.empty += 1;
  });
  const parts = [
    counts.final ? `${counts.final} 项已定稿` : "",
    counts.review ? `${counts.review} 项内部审阅` : "",
    counts.draft ? `${counts.draft} 项草稿` : "",
    counts.empty ? `${counts.empty} 项未开始` : "",
    counts.blocked ? `${counts.blocked} 项受阻` : "",
  ].filter(Boolean);
  return `${project.sections.length} 项：${parts.join("、") || "暂无完成项"}`;
}

/** 截止倒计时：7 天内琥珀色，逾期红色。 */
export function deadlineState(deadline: string | null, today: string) {
  if (!deadline) return null;
  const days = daysBetween(today, deadline);
  return {
    days,
    tone: days < 0 ? "bad" : days <= 7 ? "warn" : "quiet",
    short: days < 0 ? `逾期 ${Math.abs(days)} 天` : days === 0 ? "今天" : `${days} 天`,
  };
}

/** Server-only directory in memory. It never writes the browser workspace snapshot. */
class SubmissionClient {
  private state = initialState;
  private listeners = new Set<() => void>();
  private enabled = false;
  private generation = 0;
  private controller: AbortController | null = null;
  private poll: ReturnType<typeof setTimeout> | null = null;
  private sessionExpired: (() => Promise<boolean>) | null = null;

  getState = () => this.state;
  getServerState = () => initialState;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  private update(patch: Partial<TrackingState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((listener) => listener());
  }

  private schedule() {
    if (this.poll !== null) clearTimeout(this.poll);
    if (!this.enabled) return;
    const delay = this.state.data?.providers.some((provider) => provider.activeJob) ? 5_000 : 30_000;
    this.poll = setTimeout(() => {
      this.poll = null;
      if (document.visibilityState === "visible") void this.refresh();
      else this.schedule();
    }, delay);
  }

  start = (sessionExpired: () => Promise<boolean>) => {
    this.enabled = true;
    this.sessionExpired = sessionExpired;
    this.update(initialState);
    void this.refresh();
  };

  stop = () => {
    this.enabled = false;
    this.generation += 1;
    this.controller?.abort();
    this.controller = null;
    if (this.poll !== null) clearTimeout(this.poll);
    this.poll = null;
    this.sessionExpired = null;
    this.update(initialState);
  };

  refresh = () => {
    if (!this.enabled || this.state.pending) return Promise.resolve(false);
    return this.request();
  };

  act = (action: SubmissionAction, notice: string) => {
    if (!this.enabled || this.state.pending) return Promise.resolve(false);
    return this.request(action, notice);
  };

  private async request(action?: SubmissionAction, notice?: string): Promise<boolean> {
    const generation = ++this.generation;
    this.controller?.abort();
    if (this.poll !== null) clearTimeout(this.poll);
    this.poll = null;
    const controller = new AbortController();
    this.controller = controller;
    const current = () => this.enabled && this.generation === generation;
    this.update({ loading: !this.state.data, pending: Boolean(action), error: null, ...(action ? { notice: null } : {}) });
    const timeout = setTimeout(() => {
      if (!current()) return;
      this.generation += 1;
      controller.abort();
      this.controller = null;
      this.update({ loading: false, pending: false, error: action ? "操作未确认完成。请刷新查看当前状态后再重试。" : "投稿状态读取超时，请稍后重试。" });
      this.schedule();
    }, 15_000);
    try {
      const response = await fetch(endpoint, {
        method: action ? "POST" : "GET", credentials: "same-origin", cache: "no-store", redirect: "error",
        headers: { Accept: "application/json", ...(action ? { "Content-Type": "application/json" } : {}) },
        ...(action ? { body: JSON.stringify(action) } : {}), signal: controller.signal,
      });
      if (!current() || controller.signal.aborted) return false;
      if (response.status === 401) {
        this.update({ data: null, error: "登录已失效，请在设置中重新连接私人服务。" });
        void this.sessionExpired?.().catch(() => {});
        return false;
      }
      const body: unknown = await response.json();
      if (!current() || controller.signal.aborted) return false;
      if (!response.ok) {
        const code = body && typeof body === "object" && "error" in body ? body.error : undefined;
        this.update({ error: errorMessage(code) });
        return false;
      }
      if (!isSubmissionsResponse(body)) throw new Error("invalid-submissions-response");
      this.update({ data: body, error: null, ...(notice ? { notice } : {}) });
      return true;
    } catch {
      if (current()) this.update({ error: action ? "操作未确认完成。请刷新查看当前状态后再重试。" : this.state.data ? "投稿状态暂时无法刷新，保留上次读取的记录。" : "投稿状态暂时无法刷新，请稍后重试。" });
      return false;
    } finally {
      clearTimeout(timeout);
      if (current()) {
        this.controller = null;
        this.update({ loading: false, pending: false });
        this.schedule();
      }
    }
  }
}

type PortalSelection = {
  providerId: SubmissionProviderId;
  providerLabel: string;
  platform: SubmissionPlatform;
  loginUrl: string;
};

function defaultPortalSelection(providers: readonly SubmissionProvider[]): PortalSelection {
  const connected = providers.find((item) => item.connectionState === "connected");
  const base = connected ?? providers[0];
  if (base) return { providerId: base.id, providerLabel: base.label, platform: base.platform, loginUrl: base.loginUrl };
  return { providerId: "bmmb", providerLabel: "Springer Nature", platform: "snapp", loginUrl: "https://link.springernature.com/home/" };
}

type AddManuscriptPanelProps = {
  initialMode: "smart" | "discover";
  initialProviderId?: SubmissionProviderId | null;
  providers: readonly SubmissionProvider[];
  submissions: readonly SubmissionRecord[];
  projects: readonly Project[];
  serviceOnline: boolean;
  pending: boolean;
  act: (action: SubmissionAction, notice: string) => Promise<boolean>;
  close: () => void;
};

function AddManuscriptPanel({
  initialMode,
  initialProviderId,
  providers,
  submissions,
  projects,
  serviceOnline,
  pending,
  act,
  close,
}: AddManuscriptPanelProps) {
  const initialPortal = useMemo(() => {
    if (initialProviderId) {
      const existing = providers.find((item) => item.id === initialProviderId);
      if (existing) return { providerId: existing.id, providerLabel: existing.label, platform: existing.platform, loginUrl: existing.loginUrl };
      const preset = JOURNAL_PRESETS.find((item) => item.providerId === initialProviderId);
      if (preset) return { providerId: preset.providerId, providerLabel: preset.providerLabel, platform: preset.platform, loginUrl: preset.loginUrl };
    }
    return defaultPortalSelection(providers);
  }, [initialProviderId, providers]);

  const [mode, setMode] = useState<"smart" | "discover">(initialMode);
  const [smartInput, setSmartInput] = useState("");
  const [journalQuery, setJournalQuery] = useState(() => (initialProviderId && initialPortal.platform !== "snapp" ? initialPortal.providerLabel : ""));
  const [showAllJournals, setShowAllJournals] = useState(false);
  const [portal, setPortal] = useState<PortalSelection>(initialPortal);
  const [customUrlInput, setCustomUrlInput] = useState(initialPortal.loginUrl);
  const [editingPortalUrl, setEditingPortalUrl] = useState(false);
  const [detailUrl, setDetailUrl] = useState("");
  const [title, setTitle] = useState("");
  const [manuscriptId, setManuscriptId] = useState("");
  const [projectId, setProjectId] = useState("");
  const [showManualFields, setShowManualFields] = useState(false);
  const [parseSummary, setParseSummary] = useState<string[]>([]);
  const [error, setError] = useState("");

  const prefix = "submission-add";
  const cleanDetail = useMemo(() => cleanSnappDetailUrl(detailUrl), [detailUrl]);
  const selectedProvider = providers.find((item) => item.id === portal.providerId) ?? null;
  const selectedProject = projects.find((item) => item.id === projectId) ?? null;
  const usableProviders = useMemo(
    () => providers.filter((item) =>
      item.connectionState === "connected"
      || item.connectionState === "connecting"
      || Boolean(item.activeJob)
      || item.discoveredItems.length > 0
      || submissions.some((record) => record.provider === item.id)),
    [providers, submissions],
  );

  const filteredPresets = useMemo(() => {
    const query = journalQuery.trim().toLowerCase();
    if (!query) return showAllJournals ? JOURNAL_PRESETS : JOURNAL_PRESETS.filter((item) => item.featured);
    return JOURNAL_PRESETS.filter((item) =>
      item.name.toLowerCase().includes(query)
      || item.fullName.toLowerCase().includes(query)
      || item.aliases.some((alias) => alias.includes(query))
      || item.category.toLowerCase().includes(query),
    );
  }, [journalQuery, showAllJournals]);

  function applyPreset(preset: JournalPreset) {
    setJournalQuery(preset.name);
    setPortal({
      providerId: preset.providerId,
      providerLabel: preset.providerLabel,
      platform: preset.platform,
      loginUrl: preset.loginUrl,
    });
    setCustomUrlInput(preset.loginUrl);
    setEditingPortalUrl(false);
    if (preset.platform !== "snapp") setDetailUrl("");
    setError("");
  }

  function handleJournalInput(value: string) {
    setJournalQuery(value);
    setError("");
    const matched = findJournalPreset(value);
    if (matched) {
      setPortal({
        providerId: matched.providerId,
        providerLabel: matched.providerLabel,
        platform: matched.platform,
        loginUrl: matched.loginUrl,
      });
      setCustomUrlInput(matched.loginUrl);
      setEditingPortalUrl(false);
      if (matched.platform !== "snapp") setDetailUrl("");
      return;
    }
    const existingProvider = providers.find((item) => item.label.toLowerCase() === value.trim().toLowerCase());
    if (existingProvider) {
      setPortal({
        providerId: existingProvider.id,
        providerLabel: existingProvider.label,
        platform: existingProvider.platform,
        loginUrl: existingProvider.loginUrl,
      });
      setCustomUrlInput(existingProvider.loginUrl);
      setEditingPortalUrl(false);
      return;
    }
    if (value.trim()) {
      // Custom journal name not in preset list: expose portal URL box so any journal URL can be pasted.
      setEditingPortalUrl(true);
      const currentLooksPreset = JOURNAL_PRESETS.some((item) => item.loginUrl === customUrlInput);
      if (currentLooksPreset && !cleanDetail) {
        setCustomUrlInput("");
      }
    }
  }

  function handlePortalUrlChange(value: string) {
    setCustomUrlInput(value);
    setError("");
    const resolved = resolvePortalFromUrl(value, journalQuery.trim());
    if (!resolved) return;
    setPortal({
      providerId: resolved.providerId,
      providerLabel: resolved.providerLabel,
      platform: resolved.platform,
      loginUrl: resolved.loginUrl,
    });
    if (resolved.detailUrl) setDetailUrl(resolved.detailUrl);
    if (!journalQuery.trim() && resolved.journalName) setJournalQuery(resolved.journalName);
  }

  function handleSmartPaste(value: string) {
    setSmartInput(value);
    setError("");
    const parsed = parseSmartSubmissionInput(value);
    const chips: string[] = [];
    if (parsed.portal) {
      setPortal({
        providerId: parsed.portal.providerId,
        providerLabel: parsed.portal.providerLabel,
        platform: parsed.portal.platform,
        loginUrl: parsed.portal.loginUrl,
      });
      setCustomUrlInput(parsed.portal.loginUrl);
      setEditingPortalUrl(false);
      chips.push(parsed.detailUrl ? "Springer Nature 详情页" : `平台：${PLATFORM_LABELS[parsed.portal.platform]}`);
    }
    if (parsed.detailUrl) {
      setDetailUrl(parsed.detailUrl);
    }
    if (parsed.journalName) {
      setJournalQuery(parsed.journalName);
      chips.push(`期刊：${parsed.journalName}`);
    }
    if (parsed.manuscriptId) {
      setManuscriptId(parsed.manuscriptId);
      setShowManualFields(true);
      chips.push(`稿号：${parsed.manuscriptId}`);
    }
    if (parsed.title) {
      setTitle(parsed.title);
      setShowManualFields(true);
      chips.push("已提取标题");
    }
    setParseSummary(chips);
  }

  function fillFromProject(project: Project) {
    if (!title.trim()) {
      setTitle(project.name);
      setShowManualFields(true);
    }
    if (!journalQuery.trim() && project.targetJournal?.trim()) {
      handleJournalInput(project.targetJournal.trim());
    }
  }

  function resolveEffectivePortal(): PortalSelection | null {
    if (cleanDetail) {
      return {
        providerId: "bmmb",
        providerLabel: "Springer Nature",
        platform: "snapp",
        loginUrl: "https://link.springernature.com/home/",
      };
    }
    const preset = findJournalPreset(journalQuery);
    if (preset && !editingPortalUrl) {
      return {
        providerId: preset.providerId,
        providerLabel: preset.providerLabel,
        platform: preset.platform,
        loginUrl: preset.loginUrl,
      };
    }
    if (editingPortalUrl || !JOURNAL_PRESETS.some((item) => item.providerId === portal.providerId)) {
      const resolved = resolvePortalFromUrl(customUrlInput, journalQuery.trim());
      if (!resolved) return null;
      return {
        providerId: resolved.providerId,
        providerLabel: resolved.providerLabel,
        platform: resolved.platform,
        loginUrl: resolved.loginUrl,
      };
    }
    return portal;
  }

  async function submitSmart(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const resolved = resolveEffectivePortal();
    if (!resolved) {
      setError("请从常用期刊中选择，或粘贴有效的 HTTPS 投稿系统网址。");
      return;
    }
    const normalizedDetail = detailUrl.trim() ? cleanSnappDetailUrl(detailUrl) : null;
    if (detailUrl.trim() && !normalizedDetail) {
      setError("请输入有效的 Springer Nature 稿件详情页链接（https://submission.springernature.com/submission-details/...）。");
      return;
    }
    const cleanTitle = title.trim().replace(/\s+/gu, " ");
    if (!cleanTitle && !normalizedDetail) {
      setShowManualFields(true);
      setError("请粘贴 Springer Nature 详情页链接（可自动读取标题），或填写稿件标题，也可切到「从账号导入」。");
      return;
    }
    setError("");
    const journalName = journalQuery.trim() || (resolved.platform === "snapp" ? null : resolved.providerLabel);
    const saved = await act(
      {
        action: "track",
        provider: resolved.providerId,
        providerLabel: resolved.providerLabel,
        platform: resolved.platform,
        loginUrl: resolved.loginUrl,
        journalName,
        title: cleanTitle || null,
        manuscriptId: manuscriptId.trim() || null,
        projectId: projectId || null,
        ...(resolved.platform === "snapp" && normalizedDetail ? { detailUrl: normalizedDetail } : {}),
      },
      !cleanTitle && normalizedDetail
        ? "已添加链接。连接 Springer Nature 账号后将自动读取标题、期刊与状态。"
        : "已添加稿件。可在对应投稿账号卡片连接或检查状态。",
    );
    if (saved) close();
  }

  async function triggerPortalJob(jobAction: "connect" | "discover") {
    const resolved = resolveEffectivePortal();
    if (!resolved) {
      setError("请先选择一个期刊，或粘贴有效的 HTTPS 投稿系统网址。");
      return;
    }
    setError("");
    await act(
      {
        action: jobAction,
        provider: resolved.providerId,
        label: resolved.providerLabel,
        platform: resolved.platform,
        loginUrl: resolved.loginUrl,
      },
      jobAction === "connect"
        ? "已请求打开本机登录窗口。完成登录后，点击“扫描在投稿件”导入。"
        : "正在扫描账号中的在投稿件，结果将在完成后自动显示。",
    );
  }

  async function importDiscovered(item: DiscoveredSubmission) {
    const resolved = resolveEffectivePortal();
    if (!resolved) return;
    setError("");
    const journalName = item.journal || journalQuery.trim() || (resolved.platform === "snapp" ? null : resolved.providerLabel);
    await act(
      {
        action: "track",
        provider: resolved.providerId,
        providerLabel: resolved.providerLabel,
        platform: resolved.platform,
        loginUrl: resolved.loginUrl,
        journalName,
        title: item.title,
        manuscriptId: item.manuscriptId,
        projectId: projectId || null,
        ...(resolved.platform === "snapp" && item.detailUrl ? { detailUrl: item.detailUrl } : {}),
        ...(item.rawStatus ? { initialObservation: { rawStatus: item.rawStatus, status: item.status, statusDate: item.statusDate } } : {}),
      },
      `已加入跟踪：${item.title}`,
    );
  }

  function isAlreadyTracked(item: DiscoveredSubmission) {
    return submissions.some((record) => {
      if (record.provider !== portal.providerId) return false;
      if (item.detailUrl && record.detailUrl && item.detailUrl === record.detailUrl) return true;
      if (item.manuscriptId && record.manuscriptId && normalizeMatchText(item.manuscriptId) === normalizeMatchText(record.manuscriptId)) return true;
      return normalizeMatchText(item.title) === normalizeMatchText(record.title);
    });
  }

  const providerBusy = pending || !serviceOnline || Boolean(selectedProvider?.activeJob);
  const providerConnected = selectedProvider?.connectionState === "connected";
  const autoFillReady = Boolean(cleanDetail && !title.trim());

  return (
    <section
      className="w sub-form sub-add"
      aria-label="添加跟踪稿件"
      onKeyDown={(event) => { if (event.key === "Escape" && !pending) close(); }}
    >
      <header className="w-h sub-add-h">
        <h3>添加稿件</h3>
        <div className="sub-tabs" role="tablist" aria-label="添加方式">
          <button
            type="button"
            role="tab"
            className={`sub-tab${mode === "smart" ? " on" : ""}`}
            aria-selected={mode === "smart"}
            disabled={pending}
            onClick={() => { setMode("smart"); setError(""); }}
          >
            <Sparkles className="i" aria-hidden="true" />智能识别 / 链接
          </button>
          <button
            type="button"
            role="tab"
            className={`sub-tab${mode === "discover" ? " on" : ""}`}
            aria-selected={mode === "discover"}
            disabled={pending}
            onClick={() => { setMode("discover"); setError(""); }}
          >
            <Search className="i" aria-hidden="true" />从账号导入
          </button>
        </div>
        <button className="ibtn" type="button" aria-label="关闭添加稿件" disabled={pending} onClick={close}>
          <X className="i" aria-hidden="true" />
        </button>
      </header>

      {mode === "smart" ? (
        <form className="sub-add-body" onSubmit={submitSmart} noValidate aria-label="添加跟踪稿件">
          <div className="field">
            <div className="sub-label-row">
              <label htmlFor={`${prefix}-smart`}>粘贴投稿链接或确认邮件（自动识别）</label>
              {smartInput ? (
                <button className="btn btn-sm btn-ghost" type="button" disabled={pending} onClick={() => { setSmartInput(""); setParseSummary([]); }}>清空</button>
              ) : null}
            </div>
            <textarea
              id={`${prefix}-smart`}
              className="textarea sub-smart-box"
              rows={2}
              autoFocus
              disabled={pending}
              value={smartInput}
              onChange={(event) => handleSmartPaste(event.target.value)}
            />
            {parseSummary.length ? (
              <div className="sub-parsed" role="status" aria-live="polite">
                {parseSummary.map((item) => <span className="pill ok" key={item}><Check className="i" aria-hidden="true" />{item}</span>)}
                {autoFillReady ? <span className="pill info">将自动从网页读取标题与期刊</span> : null}
              </div>
            ) : null}
          </div>

          <div className="field">
            <label htmlFor={`${prefix}-journal`}>投稿期刊（支持搜索或输入任意期刊）</label>
            <input
              id={`${prefix}-journal`}
              className="input"
              type="text"
              value={journalQuery}
              maxLength={200}
              disabled={pending}
              onChange={(event) => handleJournalInput(event.target.value)}
            />
            <div className="sub-chips" role="group" aria-label="常用期刊">
              {filteredPresets.map((preset) => {
                const active = journalQuery.trim().toLowerCase() === preset.name.toLowerCase()
                  || (preset.providerId === portal.providerId && !journalQuery.trim() && preset.id === "bmmb");
                return (
                  <button
                    key={preset.id}
                    type="button"
                    className={`sub-chip${active ? " on" : ""}`}
                    disabled={pending}
                    title={`${preset.fullName} · ${PLATFORM_LABELS[preset.platform]}`}
                    onClick={() => applyPreset(preset)}
                  >
                    {preset.name}
                  </button>
                );
              })}
              {!journalQuery.trim() ? (
                <button
                  type="button"
                  className="sub-chip more"
                  disabled={pending}
                  onClick={() => setShowAllJournals((current) => !current)}
                >
                  {showAllJournals ? <><ChevronUp className="i" aria-hidden="true" />收起</> : <><ChevronDown className="i" aria-hidden="true" />全部 {JOURNAL_PRESETS.length} 本</>}
                </button>
              ) : null}
            </div>
          </div>

          <div className="sub-portal-bar">
            <div className="sub-portal-meta">
              <Link2 className="i" aria-hidden="true" />
              <span>投稿系统：<b>{PLATFORM_LABELS[portal.platform]}</b></span>
              {!editingPortalUrl && portal.loginUrl ? <span className="mono sub-url-preview">{portal.loginUrl.replace(/^https:\/\//u, "")}</span> : null}
              {selectedProvider?.connectionState === "connected" ? <span className="pill ok">账号已连接</span> : null}
            </div>
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              disabled={pending}
              onClick={() => setEditingPortalUrl((current) => !current)}
            >
              {editingPortalUrl ? "收起网址" : "自定义入口网址"}
            </button>
          </div>

          {editingPortalUrl ? (
            <div className="field">
              <label htmlFor={`${prefix}-portal-url`}>投稿系统入口网址（HTTPS）</label>
              <input
                id={`${prefix}-portal-url`}
                className="input"
                type="url"
                value={customUrlInput}
                maxLength={500}
                disabled={pending}
                placeholder="例如 https://www.editorialmanager.com/ophtha/ 或 https://mc.manuscriptcentral.com/bjo"
                onChange={(event) => handlePortalUrlChange(event.target.value)}
              />
            </div>
          ) : null}

          <div className="f2">
            <div className="field">
              <label htmlFor={`${prefix}-project`}>关联工作台项目（选填）</label>
              <div className="sub-inline-row">
                <select
                  id={`${prefix}-project`}
                  className="select"
                  value={projectId}
                  disabled={pending}
                  onChange={(event) => setProjectId(event.target.value)}
                >
                  <option value="">暂不关联</option>
                  {projects.map((project) => <option key={project.id} value={project.id}>{project.shortCode} · {project.name}</option>)}
                </select>
                {selectedProject && (!title.trim() || !journalQuery.trim()) ? (
                  <button
                    type="button"
                    className="btn btn-sm btn-soft"
                    disabled={pending}
                    onClick={() => fillFromProject(selectedProject)}
                  >
                    带入项目信息
                  </button>
                ) : null}
              </div>
            </div>
            {portal.platform === "snapp" ? (
              <div className="field">
                <label htmlFor={`${prefix}-detail`}>Springer Nature 详情页链接（选填）</label>
                <input
                  id={`${prefix}-detail`}
                  className="input"
                  type="url"
                  value={detailUrl}
                  maxLength={500}
                  disabled={pending}
                  placeholder="https://submission.springernature.com/submission-details/..."
                  onChange={(event) => {
                    const next = event.target.value;
                    const cleaned = cleanSnappDetailUrl(next);
                    setDetailUrl(cleaned ?? next);
                    setError("");
                  }}
                />
              </div>
            ) : (
              <div className="field">
                <label htmlFor={`${prefix}-number`}>稿件编号（选填）</label>
                <input
                  id={`${prefix}-number`}
                  className="input"
                  value={manuscriptId}
                  maxLength={160}
                  disabled={pending}
                  placeholder="同步后若网站提供会自动补全"
                  onChange={(event) => setManuscriptId(event.target.value)}
                />
              </div>
            )}
          </div>

          {cleanDetail && !showManualFields && !title.trim() ? (
            <button
              type="button"
              className="btn btn-sm btn-ghost sub-toggle-manual"
              disabled={pending}
              onClick={() => setShowManualFields(true)}
            >
              <ChevronDown className="i" aria-hidden="true" />手动补充标题或稿号（不填将自动从网页读取）
            </button>
          ) : (
            <div className="sub-manual-block">
              <div className="field">
                <label htmlFor={`${prefix}-title`}>{cleanDetail ? "稿件标题（选填，留空将自动读取）" : "稿件标题"}</label>
                <textarea
                  id={`${prefix}-title`}
                  className="textarea"
                  rows={2}
                  value={title}
                  maxLength={1000}
                  disabled={pending}
                  placeholder={cleanDetail ? "留空即可，后台读取详情页后自动填入" : "可从上方粘贴确认邮件自动提取，或切到「从账号导入」"}
                  onChange={(event) => { setTitle(event.target.value); setError(""); }}
                />
              </div>
              {portal.platform === "snapp" ? (
                <div className="field">
                  <label htmlFor={`${prefix}-number`}>稿件编号（选填）</label>
                  <input
                    id={`${prefix}-number`}
                    className="input"
                    value={manuscriptId}
                    maxLength={160}
                    disabled={pending}
                    placeholder="同步后若网站提供会自动补全"
                    onChange={(event) => setManuscriptId(event.target.value)}
                  />
                </div>
              ) : null}
            </div>
          )}

          {error ? <p role="alert" className="field-error">{error}</p> : null}

          <div className="form-actions">
            {!cleanDetail && !title.trim() ? (
              <button
                className="btn btn-sm btn-soft"
                type="button"
                disabled={pending}
                onClick={() => { setMode("discover"); setError(""); }}
              >
                <Search className="i" aria-hidden="true" />从账号导入
              </button>
            ) : null}
            <span className="sp" />
            <button className="btn btn-sm btn-ghost" type="button" disabled={pending} onClick={close}>取消</button>
            <button className="btn btn-sm btn-primary" type="submit" disabled={pending} aria-busy={pending}>
              {pending ? <span className="spin" aria-hidden="true"><RefreshCw className="i" /></span> : null}
              {pending ? <span className="vh">正在保存跟踪稿件</span> : null}
              {autoFillReady ? "自动读取并跟踪" : "开始跟踪"}
            </button>
          </div>
        </form>
      ) : (
        <div className="sub-add-body" aria-label="从账号导入">
          <div className="field">
            <label htmlFor={`${prefix}-discover-journal`}>选择要扫描的投稿账号或期刊</label>
            {usableProviders.length ? (
              <div className="sub-chips" role="group" aria-label="已有账号">
                {usableProviders.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className={`sub-chip${portal.providerId === item.id ? " on" : ""}`}
                    disabled={pending}
                    onClick={() => {
                      setPortal({ providerId: item.id, providerLabel: item.label, platform: item.platform, loginUrl: item.loginUrl });
                      setCustomUrlInput(item.loginUrl);
                      setEditingPortalUrl(false);
                      setJournalQuery(item.platform === "snapp" ? "" : item.label);
                      setError("");
                    }}
                  >
                    {item.label}
                    {item.connectionState === "connected" ? <span className="sub-chip-dot" aria-hidden="true" /> : null}
                  </button>
                ))}
              </div>
            ) : null}
            <input
              id={`${prefix}-discover-journal`}
              className="input"
              type="text"
              value={journalQuery}
              maxLength={200}
              disabled={pending}
              placeholder="搜索更多期刊（如 Ophthalmology、AJO、BJO、TVST、Cornea）或直接粘贴投稿系统网址"
              onChange={(event) => {
                const value = event.target.value;
                if (/^https?:\/\//iu.test(value.trim())) {
                  handlePortalUrlChange(value);
                  setJournalQuery(value);
                } else {
                  handleJournalInput(value);
                }
              }}
            />
            {journalQuery.trim() && !/^https?:\/\//iu.test(journalQuery.trim()) && filteredPresets.length ? (
              <div className="sub-chips" role="group" aria-label="匹配期刊">
                {filteredPresets.slice(0, 8).map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    className={`sub-chip${portal.providerId === preset.providerId ? " on" : ""}`}
                    disabled={pending}
                    onClick={() => applyPreset(preset)}
                  >
                    {preset.name}
                  </button>
                ))}
              </div>
            ) : null}
          </div>

          {editingPortalUrl ? (
            <div className="field">
              <label htmlFor={`${prefix}-discover-url`}>自定义投稿系统网址（HTTPS）</label>
              <input
                id={`${prefix}-discover-url`}
                className="input"
                type="url"
                value={customUrlInput}
                maxLength={500}
                disabled={pending}
                placeholder="https://www.editorialmanager.com/... 或 https://mc.manuscriptcentral.com/..."
                onChange={(event) => handlePortalUrlChange(event.target.value)}
              />
            </div>
          ) : null}

          <div className="sub-scan-bar">
            <div className="sub-scan-info">
              <b>{portal.providerLabel}</b>
              <span className="sub">{PLATFORM_LABELS[portal.platform]} · {selectedProvider ? connectionLabels[selectedProvider.connectionState] : "尚未连接"}</span>
              {selectedProvider?.discoveredAt ? <span className="sub">上次扫描：{timestamp(selectedProvider.discoveredAt)}</span> : null}
            </div>
            <div className="sub-scan-acts">
              <button
                type="button"
                className={`btn btn-sm ${providerConnected ? "btn-ghost" : "btn-line"}`}
                disabled={providerBusy}
                onClick={() => void triggerPortalJob("connect")}
              >
                {providerConnected ? "重新连接账号" : "连接账号"}
              </button>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                disabled={providerBusy}
                onClick={() => void triggerPortalJob("discover")}
              >
                <RefreshCw className="i" aria-hidden="true" />
                {providerConnected ? "扫描在投稿件" : "登录后扫描"}
              </button>
            </div>
          </div>

          {selectedProvider?.activeJob ? (
            <p className="sync-note" role="status">
              <span className="spin" aria-hidden="true"><RefreshCw className="i" /></span>
              {selectedProvider.activeJob.action === "connect" ? "正在打开本机登录窗口，完成后点击「登录后扫描」…" : "正在扫描投稿账号中的稿件…"}
            </p>
          ) : null}
          {selectedProvider?.errorCode ? <p className="pl-warn">{errorMessage(selectedProvider.errorCode)}</p> : null}
          {error ? <p role="alert" className="field-error">{error}</p> : null}

          {selectedProvider?.discoveredItems.length ? (
            <ul className="sub-discovered" aria-label="扫描到的稿件">
              {selectedProvider.discoveredItems.map((item, index) => {
                const tracked = isAlreadyTracked(item);
                const tone = statusPill(item.status);
                return (
                  <li key={`${item.detailUrl ?? item.manuscriptId ?? item.title}-${index}`}>
                    <div className="sub-disc-main">
                      <div className="sub-disc-meta">
                        <span className="jr">{item.journal ?? portal.providerLabel}</span>
                        {item.manuscriptId ? <span className="mono">{item.manuscriptId}</span> : null}
                        <span className={`pill${tone ? ` ${tone}` : ""}`}>{submissionStatusLabels[item.status]}</span>
                        {item.statusDate ? <span className="sub">{item.statusDate}</span> : null}
                      </div>
                      <p className="sub-disc-title">{item.title}</p>
                      {item.rawStatus ? <p className="sub">{item.rawStatus}</p> : null}
                    </div>
                    {tracked ? (
                      <span className="pill ok"><Check className="i" aria-hidden="true" />已在跟踪</span>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-sm btn-soft"
                        disabled={pending}
                        onClick={() => void importDiscovered(item)}
                      >
                        <Plus className="i" aria-hidden="true" />加入跟踪
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : selectedProvider?.discoveredAt && !selectedProvider.activeJob ? (
            <div className="sub-disc-empty">
              <p className="sub">当前账号作者列表未返回在投稿件。</p>
              {portal.platform === "snapp" ? (
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => setMode("smart")}>
                  粘贴 Springer Nature 详情页链接直接添加 →
                </button>
              ) : null}
            </div>
          ) : null}

          <div className="form-actions">
            <span className="sp" />
            <button className="btn btn-sm btn-ghost" type="button" disabled={pending} onClick={close}>完成</button>
          </div>
        </div>
      )}
    </section>
  );
}

type EditTrackingFormProps = {
  record: SubmissionRecord;
  provider: SubmissionProvider | undefined;
  projects: readonly Project[];
  pending: boolean;
  save: (action: SubmissionAction) => Promise<boolean>;
  close: () => void;
};

function EditTrackingForm({ record, provider, projects, pending, save, close }: EditTrackingFormProps) {
  const [journalName, setJournalName] = useState(record.journalName ?? "");
  const [title, setTitle] = useState(record.title);
  const [manuscriptId, setManuscriptId] = useState(record.manuscriptId ?? "");
  const [detailUrl, setDetailUrl] = useState(record.detailUrl ?? "");
  const [projectId, setProjectId] = useState(record.projectId ?? "");
  const [error, setError] = useState("");
  const prefix = `submission-form-${record.id}`;
  const identityLocked = Boolean(record.lastSuccessAt || record.history.length);
  const isSnapp = (provider?.platform ?? (record.provider === "bmmb" ? "snapp" : "generic")) === "snapp";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!title.trim()) {
      setError("请填写投稿系统中的完整稿件标题。");
      return;
    }
    const normalizedDetail = detailUrl.trim() ? cleanSnappDetailUrl(detailUrl) : null;
    if (isSnapp && detailUrl.trim() && !normalizedDetail) {
      setError("请输入有效的 Springer Nature 稿件详情页链接。");
      return;
    }
    setError("");
    const fields = {
      journalName: journalName.trim() || null,
      title: identityLocked ? title : title.trim().replace(/\s+/gu, " "),
      manuscriptId: manuscriptId.trim() || null,
      projectId: projectId || null,
      ...(isSnapp && (normalizedDetail || record.detailUrl) ? { detailUrl: normalizedDetail } : {}),
    };
    const saved = await save({ action: "update", id: record.id, ...fields });
    if (saved) close();
  }

  return (
    <form className="w sub-form" onSubmit={submit} noValidate aria-label="编辑跟踪稿件" onKeyDown={(event) => { if (event.key === "Escape" && !pending) close(); }}>
      <header className="w-h"><h3>编辑跟踪稿件</h3></header>
      <div className="f2">
        <div className="field">
          <label htmlFor={`${prefix}-journal`}>显示期刊名称</label>
          <input id={`${prefix}-journal`} className="input" value={journalName} maxLength={200} disabled={pending} placeholder={provider?.label ?? record.provider} onChange={(event) => setJournalName(event.target.value)} />
        </div>
        <div className="field">
          <label htmlFor={`${prefix}-number`}>稿件编号（选填）</label>
          <input id={`${prefix}-number`} className="input" value={manuscriptId} maxLength={160} readOnly={identityLocked} disabled={pending} onChange={(event) => setManuscriptId(event.target.value)} />
        </div>
      </div>
      <div className="field">
        <label htmlFor={`${prefix}-title`}>完整稿件标题</label>
        <textarea id={`${prefix}-title`} className="textarea" value={title} maxLength={1000} required readOnly={identityLocked} disabled={pending} autoFocus onChange={(event) => setTitle(event.target.value)} />
      </div>
      {isSnapp ? (
        <div className="field">
          <label htmlFor={`${prefix}-detail`}>投稿详情页链接（选填）</label>
          <input
            id={`${prefix}-detail`}
            className="input"
            type="url"
            value={detailUrl}
            maxLength={500}
            disabled={pending}
            onChange={(event) => {
              const cleaned = cleanSnappDetailUrl(event.target.value);
              setDetailUrl(cleaned ?? event.target.value);
            }}
          />
        </div>
      ) : null}
      <div className="field">
        <label htmlFor={`${prefix}-project`}>关联工作台项目（选填）</label>
        <select id={`${prefix}-project`} className="select" value={projectId} disabled={pending} onChange={(event) => setProjectId(event.target.value)}>
          <option value="">暂不关联</option>
          {projectId && !projects.some((project) => project.id === projectId) ? <option value={projectId}>原关联项目已不可用</option> : null}
          {projects.map((project) => <option key={project.id} value={project.id}>{project.shortCode} · {project.name}</option>)}
        </select>
      </div>
      {error ? <p role="alert" className="field-error">{error}</p> : null}
      <div className="form-actions">
        <button className="btn btn-sm btn-ghost" type="button" disabled={pending} onClick={close}>取消</button>
        <button className="btn btn-sm btn-primary" type="submit" disabled={pending} aria-busy={pending}>
          {pending ? <span className="spin" aria-hidden="true"><RefreshCw className="i" /></span> : null}
          {pending ? <span className="vh">正在保存跟踪稿件</span> : null}
          保存跟踪设置
        </button>
      </div>
    </form>
  );
}

/** 投稿跟踪的数据：只在已登录私人服务时轮询；离开页面或退出登录时停止。 */
export function useSubmissionTracking() {
  const sync = useSync();
  const [client] = useState(() => new SubmissionClient());
  const state = useSyncExternalStore(client.subscribe, client.getState, client.getServerState);
  const authorized = sync.configured && sync.authenticated;

  useEffect(() => {
    if (!authorized) return;
    client.start(sync.refresh);
    const refresh = () => { if (document.visibilityState === "visible") void client.refresh(); };
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    window.addEventListener("online", refresh);
    return () => {
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("online", refresh);
      client.stop();
    };
  }, [authorized, client, sync.refresh]);

  return { sync, client, state, authorized, data: authorized ? state.data : null };
}

export type SubmissionTrackingState = ReturnType<typeof useSubmissionTracking>;

/** 统计卡用的一行概要：跟踪篇数与各账号的连接状态。 */
export function submissionSummary(tracking: SubmissionTrackingState) {
  const { data, authorized, sync, state } = tracking;
  if (!authorized) return { count: null, line: sync.configured ? "登录私人服务后查看" : "需要本机私人服务" };
  if (!data) return { count: null, line: state.loading ? "正在读取…" : state.error ?? "暂无数据" };
  if (!data.configured) return { count: 0, line: "投稿跟踪服务尚未配置" };
  return {
    count: data.submissions.length,
    line: data.providers.filter((provider) => data.submissions.some((record) => record.provider === provider.id))
      .map((provider) => `${provider.label} ${connectionLabels[provider.connectionState]}`).join(" · ") || "—",
  };
}

/** 页面可以传入已经在用的 tracking（例如统计卡也要读同一份数据），否则自己建一个；同一时间只轮询一份。 */
export function SubmissionTracking({ compact = false, tracking }: { compact?: boolean; tracking?: SubmissionTrackingState }) {
  return tracking ? <SubmissionTrackingView compact={compact} tracking={tracking} /> : <SelfTracking compact={compact} />;
}

function SelfTracking({ compact }: { compact: boolean }) {
  const tracking = useSubmissionTracking();
  return <SubmissionTrackingView compact={compact} tracking={tracking} />;
}

function SubmissionTrackingView({ compact, tracking }: { compact: boolean; tracking: SubmissionTrackingState }) {
  const { sync, client, state, authorized, data } = tracking;
  const local = useWorkbench();
  const today = useWorkbenchDate() ?? getLocalIsoDate();
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [addMode, setAddMode] = useState<"smart" | "discover">("smart");
  const [addProvider, setAddProvider] = useState<SubmissionProviderId | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState<string | null>(null);
  const [localNotice, setLocalNotice] = useState("");
  const pending = state.pending;
  const usesPrivateHttps = !sync.localAccess && typeof window !== "undefined" && window.location.protocol === "https:" && window.location.hostname.endsWith(".ts.net");
  const canLogInRemotely = (provider: SubmissionProviderId) => provider === "bmmb" && usesPrivateHttps;
  const savedProject = (record: SubmissionRecord) => local.projects.find((project) => project.id === record.projectId);

  function adoptStage(record: SubmissionRecord) {
    const project = savedProject(record);
    const status = projectStage[record.status];
    if (!project || !status || local.persistenceStatus !== "saved" || ["conflict", "recovery-needed"].includes(sync.phase)) return;
    const saved = local.updateProject(project.id, {
      name: project.name, shortCode: project.shortCode, researchQuestion: project.researchQuestion, status,
      nextAction: project.nextAction, targetJournal: project.targetJournal ?? "", deadline: project.deadline ?? "",
      blocker: project.blocker ?? "", note: project.note ?? "",
    });
    setLocalNotice(saved ? `已采用到“${project.shortCode}”的项目阶段：${projectStatusLabels[status]}。` : "项目阶段未能更新，请检查本地保存状态。");
  }

  function openAdd(mode: "smart" | "discover" = "smart", providerId: SubmissionProviderId | null = null) {
    setConfirmingDelete(null);
    setAddMode(mode);
    setAddProvider(providerId);
    setEditing("new");
  }

  function closeForm() {
    setEditing(null);
    const target = editing && editing !== "new" ? `edit-submission-${editing}` : "add-submission";
    window.requestAnimationFrame(() => document.getElementById(target)?.focus());
  }

  function cancelDelete(id: string) {
    setConfirmingDelete(null);
    window.requestAnimationFrame(() => document.getElementById(`delete-submission-${id}`)?.focus());
  }

  async function deleteRecord(id: string) {
    if (await client.act({ action: "delete", id }, "已删除跟踪记录，可在「已删除稿件」中恢复。")) {
      setConfirmingDelete(null);
      window.requestAnimationFrame(() => document.getElementById("add-submission")?.focus());
    }
  }

  async function restoreRecord(id: string) {
    if (await client.act({ action: "restore", id }, "已恢复稿件跟踪。")) {
      window.requestAnimationFrame(() => document.getElementById(`edit-submission-${id}`)?.focus());
    }
  }

  if (compact) {
    const records = data?.configured ? data.submissions : [];
    const active = local.projects.filter((project) => !["accepted", "proof", "published"].includes(project.status)
      && !records.some((record) => record.projectId === project.id));
    const columns = submissionColumns.map((column) => ({ column, count: records.filter((record) => (column.statuses as readonly string[]).includes(record.status)).length })).filter((c) => c.count > 0);
    const badge = (record: SubmissionRecord) => recordJournalBadge(record, data?.providers);
    return (
      <>
        {!authorized ? <p className="sub">{sync.configured ? "登录私人服务后查看投稿状态。" : "投稿跟踪需要本机私人服务。"}</p> : null}
        {authorized && state.loading ? <p className="sub" role="status">正在读取投稿状态…</p> : null}
        {authorized && state.error ? <div className="notice" role="alert"><span>{state.error}</span><button className="btn btn-sm btn-line" type="button" onClick={() => void client.refresh()}>重新读取状态</button></div> : null}
        {data && !data.configured ? <p className="sub">投稿跟踪服务尚未配置。</p> : null}
        {data?.configured && !data.service.online ? <p className="sub">自动检查服务暂未运行，以下为已保存状态。</p> : null}
        {records.length ? (
          <div>
            <div className="pipe" role="img" aria-label={`稿件状态：${columns.map(({ column, count }) => `${column.label} ${count} 篇`).join("，")}`}>
              {columns.map(({ column, count }) => <i key={column.key} style={{ flex: count, background: column.pipe }} />)}
            </div>
            <div className="legend legend-pipe">
              {columns.map(({ column, count }) => <span key={column.key}><i style={column.dot} />{column.label} {count}</span>)}
            </div>
          </div>
        ) : null}
        {records.length ? (
          <ul className="plist plist-scroll" aria-label="项目与论文列表">
            {records.map((record) => {
              const provider = data?.providers.find((item) => item.id === record.provider);
              const issue = record.lastErrorCode ?? provider?.errorCode ?? (provider?.connectionState === "login_required" ? "login_required" : null);
              const label = badge(record);
              return (
                <li key={record.id} data-paper-kind="submission" data-status={record.status}>
                  <Link className="pl-t" href="/projects#submission-heading" aria-label={`${label}：${record.title}`} title={`${label}：${record.title}`}>
                    <span className="jr">{label}</span><span>{record.title}</span>
                  </Link>
                  <SubmissionPill record={record} />
                  {issue ? <p className="pl-warn">{errorMessage(issue, canLogInRemotely(record.provider))}</p> : null}
                </li>
              );
            })}
          </ul>
        ) : null}
        {active.length ? (
          <>
            <p className="grp-t">项目 · 章节定稿与截止</p>
            <ul className="plist" aria-label="进行中的项目">
              {active.map((project) => {
                const finals = project.sections.filter((section) => section.status === "final").length;
                const dl = deadlineState(project.deadline, today);
                const journal = project.targetJournal?.trim() || "未定期刊";
                return (
                  <li key={project.id} className="pj-mini" data-paper-kind="project" data-status={project.status}>
                    <Link className="pl-t" href="/projects" aria-label={`${project.shortCode} ${project.name}`} title={`${journal}：${project.name}`}><span className="jr">{project.shortCode}</span><span>{project.name}</span></Link>
                    <span className="blocks" role="img" aria-label={`${project.sections.length} 项中 ${finals} 项定稿${project.sections.some((s) => s.status === "blocked") ? `，${project.sections.filter((s) => s.status === "blocked").length} 项受阻` : ""}`}>
                      {project.sections.map((section) => <i key={section.id} className={sectionBlockClass(section.status)} />)}
                    </span>
                    {dl ? <span className={`cd${dl.tone === "quiet" ? "" : ` ${dl.tone}`}`} title={project.deadline ?? undefined}>{dl.short}</span> : <span className="cd">—</span>}
                  </li>
                );
              })}
            </ul>
          </>
        ) : null}
        {!records.length && !active.length && (!state.loading || !authorized) ? <p className="rec-empty"><span className="empty-dot" aria-hidden="true" />{data?.configured ? "暂无项目或稿件" : "暂无进行中的项目"}</p> : null}
      </>
    );
  }

  const columns = data?.configured ? submissionColumns.map((column) => ({
    column,
    records: data.submissions.filter((record) => (column.statuses as readonly string[]).includes(record.status)),
  })).filter((c) => c.column.key !== "other" || c.records.length > 0) : [];
  const activeProviders = data?.providers.filter((provider) =>
    data.submissions.some((record) => record.provider === provider.id)
    || Boolean(provider.activeJob)
    || provider.connectionState === "connecting",
  ) ?? [];

  return (
    <section className="sub-track" aria-labelledby="submission-heading">
      <div className="sec-t">
        <h2 id="submission-heading">投稿跟踪</h2>
        <span className="sp" />
        {data?.configured ? (
          <button id="add-submission" className="btn btn-line" type="button" disabled={pending || editing !== null} onClick={() => openAdd("smart", null)}>
            <Plus className="i" aria-hidden="true" />添加稿件
          </button>
        ) : null}
      </div>

      {!authorized ? <p className="w sub-empty">{sync.configured ? "请先在设置中登录私人服务，再连接投稿账号。" : "投稿跟踪需要本机私人服务。"}</p> : null}
      {authorized && state.loading ? <p className="w sub-empty" aria-live="polite">正在读取投稿跟踪状态…</p> : null}
      {authorized && state.error ? <div className="notice" role="alert"><span>{state.error}</span><button className="btn btn-sm btn-line" type="button" disabled={pending} onClick={() => void client.refresh()}>重新读取状态</button></div> : null}
      {authorized && state.notice ? <p className="sync-note" role="status">{state.notice}</p> : null}
      {authorized && localNotice ? <p className="sync-note" role="status">{localNotice}</p> : null}
      {data && !data.configured ? <p className="w sub-empty">投稿跟踪服务尚未配置。</p> : null}
      {data?.configured ? (
        <>
          {!data.service.online ? <div className="notice">自动检查服务暂未运行。已保存的稿件仍可查看，连接与检查将在服务恢复后可用。</div> : null}
          {activeProviders.length ? <div className="prov">
            {activeProviders.map((provider) => {
              const connected = provider.connectionState === "connected";
              const tone = connected ? "ok" : provider.connectionState === "error" || provider.connectionState === "login_required" ? "warn" : "";
              const tracked = data.submissions.filter((record) => record.provider === provider.id).length;
              const busy = pending || !data.service.online || Boolean(provider.activeJob);
              return (
                <section className="w prov-c" key={provider.id} role="group" aria-label={`${provider.label} 连接`}>
                  <div className="prov-h">
                    <span className={`prov-logo${connected ? "" : " off"}`} aria-hidden="true">{providerMonogram(provider)}</span>
                    <div>
                      <b>{provider.label}</b>
                      {provider.label !== PLATFORM_LABELS[provider.platform] ? <span className="sub prov-plat">{PLATFORM_LABELS[provider.platform]}</span> : null}
                    </div>
                    <span className="sp" />
                    <span className={`pill dot${tone ? ` ${tone}` : ""}`}>{connectionLabels[provider.connectionState]}</span>
                  </div>
                  {provider.activeJob ? (
                    <p className="sync-note" role="status">
                      <span className="spin" aria-hidden="true"><RefreshCw className="i" /></span>
                      {provider.activeJob.action === "connect" ? "正在准备本机登录窗口…" : provider.activeJob.action === "discover" ? "正在扫描在投稿件…" : "正在检查投稿状态…"}
                    </p>
                  ) : null}
                  {provider.errorCode ? <p className="pl-warn">{errorMessage(provider.errorCode, canLogInRemotely(provider.id))}</p> : null}
                  <div className="facts">
                    <div>最近成功<b className={provider.lastSuccessAt ? undefined : "muted"}>{timestamp(provider.lastSuccessAt)}</b></div>
                    {provider.autoRefresh && provider.nextRefreshAt ? <div>下次检查<b>{timestamp(provider.nextRefreshAt)}</b></div> : null}
                    <div>跟踪稿件<b>{tracked} 篇</b></div>
                  </div>
                  <div className="prov-a">
                    <label className="switch"><input type="checkbox" checked={provider.autoRefresh} disabled={pending} onChange={(event) => void client.act({ action: "settings", provider: provider.id, autoRefresh: event.target.checked }, event.target.checked ? "已开启自动检查。" : "已暂停自动检查，历史记录保留。")} />自动检查<span className="vh"> {provider.label}</span></label>
                    <span className="sp" />
                    {connected ? (
                      <button className="btn btn-sm btn-ghost" type="button" disabled={pending || editing !== null} onClick={() => openAdd("discover", provider.id)}>
                        <Search className="i" aria-hidden="true" />扫描稿件
                      </button>
                    ) : null}
                    <button className={`btn btn-sm ${connected ? "btn-soft" : "btn-ghost"}`} type="button" disabled={busy} onClick={() => void client.act({ action: "refresh", provider: provider.id }, "已提交检查请求，状态将在完成后更新。")}>
                      <RefreshCw className="i" aria-hidden="true" />{connected ? "立即检查" : "登录后刷新"}
                    </button>
                    {canLogInRemotely(provider.id) ? (
                      <SubmissionRemoteLogin disabled={busy} onQueued={() => { setLocalNotice("已安排后台检查稿件。"); void client.refresh(); }} />
                    ) : (
                      <button className={`btn btn-sm ${connected ? "btn-ghost" : "btn-line"}`} type="button" disabled={busy} onClick={() => void client.act({ action: "connect", provider: provider.id }, "已请求打开本机登录窗口。完成登录后，返回这里点击“登录后刷新”。")}>
                        {connected ? "重新连接账号" : "连接账号"}
                      </button>
                    )}
                  </div>
                </section>
              );
            })}
          </div> : null}
          {editing === "new" ? (
            <AddManuscriptPanel
              key={`new-${addMode}-${addProvider ?? "default"}`}
              initialMode={addMode}
              initialProviderId={addProvider}
              providers={data.providers}
              submissions={data.submissions}
              projects={local.projects}
              serviceOnline={data.service.online}
              pending={pending}
              act={client.act}
              close={closeForm}
            />
          ) : null}
          {!data.submissions.length && editing !== "new" ? (
            <div className="w empty">
              <h3>还没有跟踪的稿件</h3>
            </div>
          ) : null}
          {data.submissions.length ? (
            <div className="kanban" aria-label="稿件状态看板">
              {columns.map(({ column, records }) => (
                <section className="kb-col" key={column.key} aria-label={`${column.label} ${records.length} 篇`}>
                  <header className="kb-h"><i style={column.dot} />{column.label}<span>{records.length}</span></header>
                  {records.length ? records.map((record) => {
                    const project = savedProject(record);
                    const stage = projectStage[record.status];
                    const provider = data.providers.find((item) => item.id === record.provider);
                    const journalLabel = recordJournalBadge(record, data.providers);
                    return (
                      <article className={`kb-card${record.enabled ? "" : " is-paused"}`} key={record.id} aria-label={record.title}>
                        <SubmissionPill record={record} />
                        <h3 className="tt">{record.title}</h3>
                        <p className="ids">
                          <span className="jr">{journalLabel}</span>
                          {record.manuscriptId ? <span className="mono">{record.manuscriptId}</span> : record.autoFillIdentity ? <span className="sub">等待自动读取信息</span> : <span className="mono">待补充稿号</span>}
                          {project ? <span className="jr">{project.shortCode}</span> : record.projectId ? <span>原关联项目已不可用</span> : null}
                        </p>
                        <div className="facts">
                          <div className="fact-wide">期刊原始状态<b className={record.rawStatus ? undefined : "muted"}>{record.rawStatus ?? "等待首次读取"}</b></div>
                          <div>状态日期<b>{record.statusDate ?? (record.lastSuccessAt ? "期刊未提供" : "尚无日期")}</b></div>
                          <div>最近检查<b>{timestamp(record.lastCheckedAt)}</b></div>
                          <div>最近成功<b className={record.lastSuccessAt ? undefined : "muted"}>{timestamp(record.lastSuccessAt)}</b></div>
                        </div>
                        {record.lastErrorCode ? <p className="pl-warn">{errorMessage(record.lastErrorCode, canLogInRemotely(record.provider))} 以上保留最近一次成功状态。</p> : null}
                        <div className="acts">
                          <button id={`edit-submission-${record.id}`} className="btn btn-sm btn-ghost" type="button" disabled={pending || editing !== null} onClick={() => { setConfirmingDelete(null); setEditing(record.id); }}>编辑跟踪</button>
                          <button className="btn btn-sm btn-ghost" type="button" disabled={pending} onClick={() => void client.act({ action: "update", id: record.id, enabled: !record.enabled }, record.enabled ? "已暂停这篇稿件的跟踪，历史记录保留。" : "已恢复稿件跟踪。")}>{record.enabled ? "暂停跟踪" : "恢复跟踪"}</button>
                          <button id={`delete-submission-${record.id}`} className="btn btn-sm btn-danger" type="button" disabled={pending || editing !== null} onClick={() => setConfirmingDelete(record.id)}>删除跟踪</button>
                          {project && stage && project.status !== stage && record.lastSuccessAt && !record.lastErrorCode ? (
                            <button className="btn btn-sm btn-soft" type="button" disabled={pending || !local.hydrated || local.persistenceStatus !== "saved" || ["conflict", "recovery-needed"].includes(sync.phase)} onClick={() => adoptStage(record)}>采用到项目阶段：{projectStatusLabels[stage]}</button>
                          ) : null}
                        </div>
                        {confirmingDelete === record.id ? (
                          <div className="confirm" role="group" aria-label={`确认删除跟踪：${record.title}`} onKeyDown={(event) => { if (event.key === "Escape" && !pending) cancelDelete(record.id); }}>
                            <span>从工作台移除这条跟踪？可在「已删除稿件」中恢复。</span>
                            <div className="r">
                              <button className="btn btn-sm btn-line" type="button" autoFocus disabled={pending} onClick={() => cancelDelete(record.id)}>取消</button>
                              <button className="btn btn-sm btn-danger-solid" type="button" disabled={pending} onClick={() => void deleteRecord(record.id)}>确认删除</button>
                            </div>
                          </div>
                        ) : null}
                        {record.history.length ? (
                          <details className="kb-history">
                            <summary>状态历史 · {record.history.length} 条</summary>
                            <ol>{record.history.map((item) => <li key={item.id}><b>{item.rawStatus ?? submissionStatusLabels[item.status]}</b><span>{submissionStatusLabels[item.status]} · 发现于 {timestamp(item.observedAt)}{item.statusDate ? ` · 期刊日期 ${item.statusDate}` : ""}</span></li>)}</ol>
                          </details>
                        ) : null}
                        {editing === record.id ? <EditTrackingForm key={record.id} record={record} provider={provider} projects={local.projects} pending={pending} save={(action) => client.act(action, "已保存稿件跟踪设置。")} close={closeForm} /> : null}
                      </article>
                    );
                  }) : <p className="kb-empty">暂无</p>}
                </section>
              ))}
            </div>
          ) : null}
          {data.deletedSubmissions.length ? (
            <details className="w sub-deleted">
              <summary>已删除稿件 · {data.deletedSubmissions.length} 篇</summary>
              <ul>
                {data.deletedSubmissions.map((record) => (
                  <li key={record.id}>
                    <div>
                      <b>{record.title}</b>
                      <p className="sub">{recordJournalBadge(record, data.providers)}{record.manuscriptId ? ` · ${record.manuscriptId}` : ""} · 删除于 {timestamp(record.deletedAt)}</p>
                    </div>
                    <button className="btn btn-sm btn-line" type="button" aria-label={`恢复跟踪：${record.title}`} disabled={pending || editing !== null} onClick={() => void restoreRecord(record.id)}>恢复跟踪</button>
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </>
      ) : null}
    </section>
  );
}
