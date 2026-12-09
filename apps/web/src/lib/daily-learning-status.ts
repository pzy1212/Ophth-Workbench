import type { DailyRunStatus } from "@ophth-workbench/shared";

export function dailyLearningFailureMessage(run: DailyRunStatus | null): string | null {
  if (!run || !["failed", "partial"].includes(run.status)) return null;
  switch (run.message) {
    case "provider_budget_exhausted": return "本次更新已达到每日生成上限，尚未补齐今日内容。";
    case "provider_auth_required": return "内容生成需要重新登录，已发布内容仍可阅读。";
    case "source_insufficient": return "本次未找到足够的合格全文，今日内容尚未补齐。";
    case "source_figures_unavailable": return "本期原文配图尚未准备好，已发布内容仍可阅读。";
    case "source_network_unavailable": return "文献来源暂时无法连接，今日内容尚未补齐。";
    case "provider_timeout": return "本次内容生成超时，已发布内容仍可阅读。";
    case "provider_evidence_invalid":
    case "worker_evidence_invalid": return "本次生成未通过来源证据核对，今日内容尚未补齐。";
    default: return null;
  }
}
