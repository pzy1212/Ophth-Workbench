"use client";

import { AlertTriangle, ArrowRight, Check, RefreshCcw } from "lucide-react";
import Link from "next/link";

import { useSync } from "./sync-provider";
import { syncPhaseDescription, syncPhaseLabel, syncPhaseTone } from "./sync-settings";

function formatTimestamp(value: string | null | undefined) {
  if (!value || Number.isNaN(Date.parse(value))) return "尚无记录";
  return new Intl.DateTimeFormat("zh-CN", {
    month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Shanghai",
  }).format(new Date(value));
}

/** 首页底部的“保存与备份”条：同步状态、最近备份与恢复验证时间。 */
export function SyncStatusCard({ headingId = "sync-title" }: { headingId?: string }) {
  const sync = useSync();
  const tone = syncPhaseTone(sync.phase);
  const label = sync.localAccess && sync.phase === "current" ? "已自动保存到本机" : syncPhaseLabel(sync.phase, sync.localAccess);
  const description = sync.phase === "conflict" || sync.phase === "offline" ? syncPhaseDescription(sync.phase, sync.localAccess) : undefined;
  return (
    <>
      <span className={`sync-ok sync-${tone}`} aria-hidden="true">
        {tone === "success" ? <Check className="i" /> : tone === "warning" ? <AlertTriangle className="i" /> : <RefreshCcw className="i" />}
      </span>
      <div className="sync-t">
        <h2 id={headingId}>保存与备份</h2>
        <span><b className="sync-phase">{label}</b>{description ? <> · <span>{description}</span></> : null}</span>
      </div>
      {sync.authenticated || sync.localAccess ? (
        <div className="sync-facts">
          <div>最近备份<b>{formatTimestamp(sync.backup?.lastSuccessAt)}</b></div>
          <div>恢复验证<b>{formatTimestamp(sync.backup?.lastRestoreCheckAt)}</b></div>
        </div>
      ) : null}
      <Link className="more" href="/settings#sync-settings-title">{sync.localAccess ? "查看保存与备份" : "同步设置"}<ArrowRight className="i" aria-hidden="true" /></Link>
    </>
  );
}
