export type SubmissionProviderId = string;
export type SubmissionPlatform =
  | "snapp"
  | "ejp"
  | "editorial-manager"
  | "scholarone"
  | "wiley"
  | "mdpi"
  | "frontiers"
  | "nature-mts"
  | "generic";
export type SubmissionConnectionState = "disconnected" | "login_required" | "connecting" | "connected" | "error";
export type SubmissionStatus = "submitted" | "technical-check" | "with-editor" | "reviewer-invited" | "under-review" | "reviews-received" | "decision-pending" | "revision-requested" | "revision-submitted" | "accepted" | "rejected" | "withdrawn" | "published" | "unknown";

export const submissionStatusLabels: Record<SubmissionStatus, string> = {
  submitted: "submitted", "technical-check": "technical check", "with-editor": "with editor", "reviewer-invited": "reviewer invited", "under-review": "under review", "reviews-received": "reviews received", "decision-pending": "decision pending", "revision-requested": "revision requested", "revision-submitted": "revision submitted", accepted: "accepted", rejected: "rejected", withdrawn: "withdrawn", published: "published", unknown: "awaiting status",
};

export const submissionErrorLabels: Record<string, string> = {
  login_required: "请在本机登录投稿网站后重新检查。",
  verification_required: "投稿网站需要完成验证码或身份验证。",
  network_unavailable: "暂时无法连接投稿网站，请稍后重试。",
  page_unrecognized: "页面结构未识别，已有投稿状态已保留。",
  manuscript_not_found: "未找到这篇稿件，请核对标题、稿号和登录账号。",
  target_not_found: "未找到这篇稿件，请核对标题、稿号和登录账号。",
  ambiguous_match: "找到了多个可能匹配的稿件，请填写准确稿号。",
  worker_unavailable: "本机投稿检查服务尚未就绪。",
  worker_interrupted: "上次检查被中断，请重新检查。",
  browser_unavailable: "无法打开本机登录浏览器。",
  profile_in_use: "登录窗口正在使用，请完成操作后重试。",
  navigation_blocked: "投稿网站跳转到了未支持的入口。",
  provider_error: "检查暂未完成，已有投稿状态已保留。",
  unavailable: "投稿状态服务暂不可用，请稍后重试。",
  duplicate_submission: "稿件已经在跟踪列表中。请核对同一期刊下的标题、稿号和链接。",
  identity_locked: "已有状态历史的稿件不能更改标题或稿号，请为另一篇稿件新增跟踪记录。",
  invalid_submission: "请核对投稿期刊、网址或稿件信息。",
  invalid_detail_url: "请输入有效的 Springer Nature 稿件详情页链接。",
  not_found: "跟踪记录已不存在，请刷新页面。",
};

export interface SubmissionJob {
  id: string;
  action: "connect" | "refresh" | "discover";
  state: "queued" | "running";
  createdAt: string;
  startedAt: string | null;
}

export interface DiscoveredSubmission {
  title: string;
  manuscriptId: string | null;
  journal: string | null;
  rawStatus: string | null;
  status: SubmissionStatus;
  statusDate: string | null;
  detailUrl: string | null;
}

export interface SubmissionProvider {
  id: SubmissionProviderId;
  label: string;
  platform: SubmissionPlatform;
  loginUrl: string;
  connectionState: SubmissionConnectionState;
  lastCheckedAt: string | null;
  lastSuccessAt: string | null;
  errorCode: string | null;
  autoRefresh: boolean;
  nextRefreshAt: string | null;
  activeJob: SubmissionJob | null;
  discoveredAt: string | null;
  discoveredItems: DiscoveredSubmission[];
}

export interface SubmissionHistoryEntry {
  id: string;
  rawStatus: string;
  status: SubmissionStatus;
  statusDate: string | null;
  observedAt: string;
}

export interface SubmissionRecord {
  id: string;
  provider: SubmissionProviderId;
  journalName: string | null;
  title: string;
  manuscriptId: string | null;
  projectId: string | null;
  detailUrl: string | null;
  autoFillIdentity: boolean;
  enabled: boolean;
  rawStatus: string | null;
  status: SubmissionStatus;
  statusDate: string | null;
  lastCheckedAt: string | null;
  lastSuccessAt: string | null;
  lastErrorCode: string | null;
  history: SubmissionHistoryEntry[];
}

export type DeletedSubmission = Pick<SubmissionRecord, "id" | "provider" | "journalName" | "title" | "manuscriptId"> & { deletedAt: string };

export interface SubmissionsResponse {
  configured: boolean;
  service: { online: boolean; heartbeatAt: string | null };
  providers: SubmissionProvider[];
  submissions: SubmissionRecord[];
  deletedSubmissions: DeletedSubmission[];
}

export interface InitialSubmissionObservation {
  rawStatus: string;
  status: SubmissionStatus;
  statusDate: string | null;
}

export type SubmissionAction =
  | { action: "connect" | "refresh" | "discover"; provider: SubmissionProviderId; label?: string; platform?: SubmissionPlatform; loginUrl?: string }
  | {
      action: "track";
      provider: SubmissionProviderId;
      providerLabel?: string;
      platform?: SubmissionPlatform;
      loginUrl?: string;
      journalName?: string | null;
      title?: string | null;
      manuscriptId: string | null;
      projectId: string | null;
      detailUrl?: string | null;
      initialObservation?: InitialSubmissionObservation | null;
    }
  | { action: "update"; id: string; enabled?: boolean; projectId?: string | null; journalName?: string | null; title?: string; manuscriptId?: string | null; detailUrl?: string | null }
  | { action: "delete" | "restore"; id: string }
  | { action: "settings"; provider: SubmissionProviderId; autoRefresh: boolean };

export const emptySubmissionsResponse = (): SubmissionsResponse => ({ configured: false, service: { online: false, heartbeatAt: null }, providers: [], submissions: [], deletedSubmissions: [] });

const validPlatforms = new Set<SubmissionPlatform>(["snapp", "ejp", "editorial-manager", "scholarone", "wiley", "mdpi", "frontiers", "nature-mts", "generic"]);
const providerIdPattern = /^[a-z0-9][a-z0-9_-]{0,63}$/u;

function object(value: unknown): value is Record<string, unknown> { return value !== null && typeof value === "object" && !Array.isArray(value); }
function nullableText(value: unknown): boolean { return value === null || typeof value === "string"; }
function time(value: unknown): boolean { return value === null || (typeof value === "string" && !Number.isNaN(Date.parse(value))); }
function status(value: unknown): value is SubmissionStatus { return typeof value === "string" && Object.hasOwn(submissionStatusLabels, value); }
function providerId(value: unknown): value is SubmissionProviderId { return typeof value === "string" && providerIdPattern.test(value); }
function platform(value: unknown): value is SubmissionPlatform { return typeof value === "string" && validPlatforms.has(value as SubmissionPlatform); }
function validHttpsUrl(value: unknown): boolean {
  if (typeof value !== "string" || value.length < 10 || value.length > 500) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && (!url.port || url.port === "443") && Boolean(url.hostname) && url.hostname !== "localhost" && url.hostname.includes(".");
  } catch { return false; }
}
function history(value: unknown): boolean {
  return object(value) && typeof value.id === "string" && typeof value.rawStatus === "string" && status(value.status) && time(value.statusDate) && typeof value.observedAt === "string" && time(value.observedAt);
}
function job(value: unknown): boolean {
  return value === null || (object(value) && typeof value.id === "string" && ["connect", "refresh", "discover"].includes(String(value.action)) && ["queued", "running"].includes(String(value.state)) && typeof value.createdAt === "string" && time(value.createdAt) && time(value.startedAt));
}
function discoveredItem(value: unknown): boolean {
  return object(value) && typeof value.title === "string" && nullableText(value.manuscriptId) && nullableText(value.journal) && nullableText(value.rawStatus) && status(value.status) && time(value.statusDate) && nullableText(value.detailUrl);
}
function submissionIdentity(value: unknown): value is Record<string, unknown> {
  return object(value) && typeof value.id === "string" && providerId(value.provider) && nullableText(value.journalName) && typeof value.title === "string" && nullableText(value.manuscriptId);
}
export function isSubmissionsResponse(value: unknown): value is SubmissionsResponse {
  if (!object(value) || typeof value.configured !== "boolean" || !object(value.service) || typeof value.service.online !== "boolean" || !time(value.service.heartbeatAt) || !Array.isArray(value.providers) || !Array.isArray(value.submissions) || !Array.isArray(value.deletedSubmissions)) return false;
  if (!value.providers.every((item: unknown) => object(item) && providerId(item.id) && typeof item.label === "string" && platform(item.platform) && validHttpsUrl(item.loginUrl) && ["disconnected", "login_required", "connecting", "connected", "error"].includes(String(item.connectionState)) && time(item.lastCheckedAt) && time(item.lastSuccessAt) && nullableText(item.errorCode) && typeof item.autoRefresh === "boolean" && time(item.nextRefreshAt) && job(item.activeJob) && time(item.discoveredAt) && Array.isArray(item.discoveredItems) && item.discoveredItems.every(discoveredItem))) return false;
  return value.deletedSubmissions.every((item: unknown) => submissionIdentity(item) && typeof item.deletedAt === "string" && time(item.deletedAt))
    && value.submissions.every((item: unknown) => submissionIdentity(item) && nullableText(item.projectId) && nullableText(item.detailUrl) && typeof item.autoFillIdentity === "boolean" && typeof item.enabled === "boolean" && nullableText(item.rawStatus) && status(item.status) && time(item.statusDate) && time(item.lastCheckedAt) && time(item.lastSuccessAt) && nullableText(item.lastErrorCode) && Array.isArray(item.history) && item.history.every(history));
}
