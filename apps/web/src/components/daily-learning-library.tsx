"use client";

import { isDailyRunStalled, ophthalmologySpecialtyLabels, type DailyLearningKind, type DailyLearningSummary } from "@ophth-workbench/shared";
import { ArrowRight, List, ListCollapse, RefreshCcw } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useId, useState } from "react";

import { useDailyLearning } from "@/components/daily-learning-provider";
import { LearningFigureViewer } from "@/components/learning-figure-viewer";
import { CaseMark, LearnMark } from "@/components/navigation-icons";
import { ReadingBadge } from "@/components/reading-badge";
import { dailyLearningFailureMessage } from "@/lib/daily-learning-status";
import { librarySearchTerms, matchesLibraryTerms } from "@/lib/library-search";
import { useWorkbenchDate } from "@/lib/use-workbench-date";
import { useWorkbench } from "@/lib/workbench-store";


export function dailyLearningHref(entry: Pick<DailyLearningSummary, "kind" | "id">) {
  return `${entry.kind === "case" ? "/cases" : "/learn"}/daily/${entry.id}`;
}

export function DailyLearningAvailability({ compact = false }: { compact?: boolean }) {
  const daily = useDailyLearning();
  const today = useWorkbenchDate();
  if (daily.phase === "signed-out") return <div className="daily-state"><p>登录私人服务后查看每日内容。</p><Link className="more" href="/settings#sync-settings-title">前往设置登录<ArrowRight className="i" aria-hidden="true" /></Link></div>;
  if (daily.phase === "unconfigured") return <div className="daily-state"><p>每日内容服务尚未启用。</p><Link className="more" href="/settings#sync-settings-title">查看服务设置<ArrowRight className="i" aria-hidden="true" /></Link></div>;
  if (daily.phase === "disabled" || daily.phase === "loading") return <p className="daily-state" role="status">正在读取每日内容…</p>;
  if (daily.phase === "error") return <div className="daily-state">
    <p className="field-error" role="alert">{daily.error ?? "每日内容暂时无法读取。"}</p>
    <button className="btn btn-sm btn-line" type="button" onClick={() => { void daily.refresh(); }}>重试读取</button>
  </div>;
  const period = daily.schedule?.issueDate ?? today;
  const twoDay = daily.schedule?.intervalDays === 2;
  const runDate = daily.run?.date === period ? twoDay ? "本期" : "今天" : daily.run?.date;
  const stalled = isDailyRunStalled(daily.run);
  const issue = dailyLearningFailureMessage(daily.run?.date === period ? daily.run : null);
  const message = stalled ? "更新任务暂时没有响应，已发布内容仍可阅读。"
    : daily.run?.status === "running" ? `正在准备${runDate}的内容，发布后会自动更新。`
    : daily.run?.status === "failed" ? `${runDate}的内容更新未完成。已有内容仍保留在目录中。`
      : daily.run?.status === "partial" ? `${runDate}已发布 ${daily.run.caseCount} 篇病例、${daily.run.lessonCount} 个疾病主题，本次更新尚未齐全。`
        : compact ? (twoDay ? "本期内容尚未就绪。" : "今日内容尚未就绪。") : "尚无每日文献。";
  return <div className="daily-state"><p role={daily.run?.status === "running" ? "status" : undefined}>{message}</p>
    {issue ? <p role="status">{issue}</p> : null}
    {!compact ? <button className="btn btn-sm btn-line" type="button" onClick={() => { void daily.refresh(); }}>刷新每日内容</button> : null}
  </div>;
}

/** 下一期的说明：每两天更新时写明下期时间。 */
export function dailyCadence(schedule: { intervalDays: number; issueDate: string; nextUpdateDate: string } | null | undefined, latestDate: string | undefined) {
  if (!schedule) return null;
  if (schedule.intervalDays !== 2) return "每天更新";
  return latestDate === schedule.issueDate ? `每两天更新 · 下期 ${schedule.nextUpdateDate} 07:00` : `每两天更新 · 本期 ${schedule.issueDate} 正在准备`;
}

export function DailyLearningLibrary({ kind, query = "" }: { kind: DailyLearningKind; query?: string }) {
  const daily = useDailyLearning();
  const { hydrated, readingRecords } = useWorkbench();
  const today = useWorkbenchDate();
  const headingId = useId();
  const allRequested = useSearchParams()?.get("view") === "all";
  const [showAll, setShowAll] = useState(allRequested);
  const entries = daily.entries.filter((entry) => entry.kind === kind && (!today || entry.date <= today))
    .sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
  const terms = librarySearchTerms(query);
  const searching = terms.length > 0;
  const matches = searching ? entries.filter((entry) => matchesLibraryTerms(terms, [
    entry.title, entry.englishTitle, entry.summary, entry.specialty, ophthalmologySpecialtyLabels[entry.specialty],
    ...(entry.preview?.sections.flatMap(({ title, text, items }) => [title, ...(items ?? [text])]) ?? []),
    ...(entry.preview?.sources.flatMap(({ title, doi, pmid, pmcid }) => [title, doi, pmid, pmcid]) ?? []),
  ])) : entries;
  const visibleEntries = showAll || searching ? matches : matches.slice(0, 6);
  const period = daily.schedule?.issueDate ?? today;
  const twoDay = daily.schedule?.intervalDays === 2;
  const currentRun = daily.run?.date === period ? daily.run : null;
  const stalled = isDailyRunStalled(daily.run);
  const issue = dailyLearningFailureMessage(currentRun);
  const updating = daily.phase === "loading";
  const cadence = dailyCadence(daily.schedule, entries[0]?.date);
  const Mark = kind === "case" ? CaseMark : LearnMark;
  const catalogToggleLabel = showAll ? "收起往期内容" : `查看全部 ${entries.length} 期`;
  const CatalogToggleIcon = showAll ? ListCollapse : List;

  return (
    <section className="w" aria-labelledby={headingId}>
      <header className="w-h daily-library-header">
        <span className="mchip"><Mark className="g" /></span>
        <h2 id={headingId}>{kind === "case" ? "每日病例" : "每日疾病学习"}</h2>
        <span className="sp" />
        {cadence ? <span className="sub daily-library-cadence">{cadence}</span> : null}
        {entries.length > 0 ? (
          <button className="ibtn boxed" type="button" aria-label="刷新目录" title="刷新目录" disabled={updating} onClick={() => { void daily.refresh(); }}>
            <RefreshCcw className={`i${updating ? " spin-i" : ""}`} aria-hidden="true" />
          </button>
        ) : null}
        {!searching && entries.length > 6 ? (
          <button className="ibtn" type="button" aria-label={catalogToggleLabel} title={catalogToggleLabel} aria-expanded={showAll} aria-controls={`${headingId}-entries`} onClick={() => setShowAll((expanded) => !expanded)}>
            <CatalogToggleIcon className="i" aria-hidden="true" />
          </button>
        ) : null}
      </header>
      {entries.length === 0 ? <DailyLearningAvailability /> : <>
        {updating ? <p className="sub" role="status">正在更新目录，已保存内容仍可阅读。</p> : null}
        {daily.phase === "error" ? <div className="notice"><span role="alert">{daily.error ?? "目录更新未完成，当前内容已保留。"}</span><button className="btn btn-sm btn-line" type="button" onClick={() => { void daily.refresh(); }}>重试读取</button></div> : null}
        {stalled ? <p className="sub" role="status">更新任务暂时没有响应，已发布内容仍可阅读。</p> : currentRun?.status === "running" ? <p className="sub">正在准备{twoDay ? "本期" : "今天"}的内容。</p> : currentRun?.status === "failed" ? <p className="sub">{twoDay ? "本期" : "今天"}的更新未完成，往期内容仍可阅读。</p> : currentRun?.status === "partial" ? <p className="sub">{twoDay ? "本期" : "今日"}已发布 {currentRun.caseCount} 篇病例、{currentRun.lessonCount} 个疾病主题，本次更新尚未齐全。</p> : null}
        {issue ? <p className="sub" role="status">{issue}</p> : null}
        {searching ? <p className="sub" role="status">{matches.length ? `找到 ${matches.length} 条文献` : "没有匹配的文献"}</p> : null}
        {visibleEntries.length ? <ol id={`${headingId}-entries`} className="lib-grid">
          {visibleEntries.map((entry) => {
            const reading = readingRecords.find((record) => record.kind === kind && record.contentId === entry.id);
            const status = reading?.status ?? "queued";
            const firstFigure = entry.preview?.figures[0];
            return <li className={`lib-card ${kind === "case" ? "m-case" : "m-learn"}`} key={entry.id}>
              <div className="thumb lib-thumb">
                <LearningFigureViewer figures={entry.preview?.figures ?? []} sources={entry.preview?.sources ?? []} thumbnail />
              </div>
              <div className="body">
                <div className="chips">
                  {entry.date === period ? <span className="pill info dot">{twoDay ? "本期更新" : "今日更新"}</span> : null}
                  <time className="date" dateTime={entry.date}>{entry.date}</time>
                  <span className="pill">{ophthalmologySpecialtyLabels[entry.specialty]}</span>
                  {hydrated ? <ReadingBadge kind={kind} status={status} bookmarked={reading?.bookmarked} /> : null}
                </div>
                <h3 className="tt"><Link href={dailyLearningHref(entry)}>{entry.title}</Link></h3>
                {entry.englishTitle ? <p className="en" lang="en">{entry.englishTitle}</p> : null}
                <p className="sum sum-full">{entry.summary}</p>
              </div>
              <div className="row-foot">
                <span className="lic">{firstFigure?.license ?? entry.preview?.sources[0]?.license ?? ""}</span>
                <Link className="go" href={dailyLearningHref(entry)} aria-label={`${status === "completed" ? "回看" : status === "in-progress" ? "继续阅读" : kind === "case" ? "开始精读" : "开始学习"} ${entry.title}`}>
                  {status === "completed" ? "回看内容" : status === "in-progress" ? "继续阅读" : kind === "case" ? "开始精读" : "开始学习"}<ArrowRight className="i" aria-hidden="true" />
                </Link>
              </div>
            </li>;
          })}
        </ol> : null}
      </>}
    </section>
  );
}
