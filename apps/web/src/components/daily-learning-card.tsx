"use client";

import { isDailyRunStalled, ophthalmologySpecialtyLabels, type DailyLearningKind, type DailyLearningSummary } from "@ophth-workbench/shared";
import { ArrowRight, List } from "lucide-react";
import Link from "next/link";
import { useId, useState, type ReactNode } from "react";

import { DailyLearningAvailability, dailyCadence, dailyLearningHref } from "@/components/daily-learning-library";
import { useDailyLearning } from "@/components/daily-learning-provider";
import { DailyLearningContent } from "@/components/daily-learning-content";
import { completionWeeks } from "@/components/knowledge-library";
import { LearningFigureViewer } from "@/components/learning-figure-viewer";
import { CaseMark, LearnMark } from "@/components/navigation-icons";
import { ReadingBadge } from "@/components/reading-badge";
import { Heat, Rings } from "@/components/spectrum/viz";
import { dailyLearningFailureMessage } from "@/lib/daily-learning-status";
import { getLocalIsoDate } from "@/lib/format";
import { useWorkbenchDate } from "@/lib/use-workbench-date";
import { useWorkbench } from "@/lib/workbench-store";

const lessonTabs = [["recognition", "概述"], ["diagnosis", "诊断思路"], ["imaging", "影像阅片"], ["differential", "鉴别诊断"], ["treatment", "治疗"]] as const;

function LessonPreview({ entry }: { entry: DailyLearningSummary }) {
  const [preferredTab, setTab] = useState("imaging");
  const prefix = useId();
  const preview = entry.preview;
  const tabs = lessonTabs.flatMap(([key, title]) => {
    const section = preview?.sections.find((item) => item.key === key);
    const items = (section?.items ?? (section ? [section.text] : [])).filter((text) => text !== "原文未报告");
    if (key === "recognition" && !items.length) items.push(entry.summary);
    return items.length || (key === "imaging" && preview?.figures.length) ? [{ key, title, items }] : [];
  });
  const tab = tabs.find(({ key }) => key === preferredTab)?.key ?? tabs[0]?.key;
  return (
    <>
      <div role="tablist" aria-label="疾病学习章节" className="ptabs mod lx-tabs">
        {tabs.map(({ key, title }, index) => (
          <button
            key={key}
            id={`${prefix}-${key}`}
            role="tab"
            type="button"
            aria-selected={tab === key}
            aria-controls={`${prefix}-${key}-panel`}
            tabIndex={tab === key ? 0 : -1}
            onClick={() => setTab(key)}
            onKeyDown={(event) => {
              const direction = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
              const next = direction ? (index + direction + tabs.length) % tabs.length : event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : null;
              if (next !== null) {
                event.preventDefault();
                const nextKey = tabs[next]!.key;
                setTab(nextKey);
                document.getElementById(`${prefix}-${nextKey}`)?.focus();
              }
            }}
          >
            {title}
          </button>
        ))}
      </div>
      {tabs.map(({ key, items }) => {
        const imaging = key === "imaging";
        return (
          <div
            key={key}
            id={`${prefix}-${key}-panel`}
            role="tabpanel"
            aria-labelledby={`${prefix}-${key}`}
            hidden={tab !== key}
            tabIndex={tab === key ? 0 : -1}
            className="lx-panel"
          >
            {imaging ? <LearningFigureViewer figures={preview?.figures ?? []} sources={preview?.sources ?? []} /> : null}
            {items.length > 0 ? (
              <div className="lx-text">
                <DailyLearningContent lesson sectionKey={key} items={items.map((text) => ({ text }))} />
              </div>
            ) : null}
          </div>
        );
      })}
    </>
  );
}

function readingAction(kind: DailyLearningKind, status: string | undefined) {
  return status === "completed" ? "回看内容" : status === "in-progress" ? "继续阅读" : kind === "case" ? "开始精读" : "开始学习";
}

/**
 * 首页的 Case / Learn 卡片：本期内容、阅读状态与小环；Case 带病例词汇与近 12 周精读点阵，
 * Learn 带章节标签与原文配图。没有内容时显示每日内容服务的状态。
 */
export function DailyLearningCard({ kind, className, headerExtra, detailKey }: {
  kind: DailyLearningKind;
  className?: string;
  /** 卡片标题行最后的“展开”按钮。 */
  headerExtra?: ReactNode;
  detailKey?: string;
}) {
  const daily = useDailyLearning();
  const { hydrated, readingRecords } = useWorkbench();
  const today = useWorkbenchDate() ?? getLocalIsoDate();
  const headingId = useId();
  const entries = daily.entries.filter((entry) => entry.kind === kind && entry.date <= today)
    .sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
  const latestDate = entries[0]?.date;
  const selected = entries.filter((entry) => entry.date === latestDate).slice(0, kind === "case" ? 2 : 1);
  const period = daily.schedule?.issueDate ?? today;
  const twoDay = daily.schedule?.intervalDays === 2;
  const issue = dailyLearningFailureMessage(daily.run?.date === period ? daily.run : null);
  const first = selected[0];
  const records = readingRecords.filter((record) => record.kind === kind);
  const recordOf = (entry: DailyLearningSummary) => records.find((record) => record.contentId === entry.id);
  const isCase = kind === "case";
  const Mark = isCase ? CaseMark : LearnMark;
  const catalogLabel = isCase ? "查看全部病例" : "查看全部主题";
  const sharesIssueWithLesson = isCase && daily.entries.some((entry) => entry.kind === "lesson" && entry.date === latestDate);
  const cadence = sharesIssueWithLesson ? null : dailyCadence(daily.schedule, latestDate);
  const readCount = selected.filter((entry) => recordOf(entry)?.status === "completed").length;
  const quizAnswered = first ? Object.keys(recordOf(first)?.quizAnswers ?? {}).length : 0;
  const completedDates = records.filter((record) => record.completedAt).map((record) => getLocalIsoDate(new Date(record.completedAt!)));
  const weeks = completionWeeks(completedDates, today);
  const thisWeek = weeks[weeks.length - 1]!.reduce((sum, cell) => sum + (cell.date <= today ? cell.level : 0), 0);
  const total12Weeks = weeks.flat().reduce((sum, cell) => sum + (cell.date <= today ? cell.level : 0), 0);
  const activeDays12Weeks = weeks.flat().filter((cell) => cell.date <= today && cell.level > 0).length;

  return (
    <section className={`w learning-card ${isCase ? "m-case" : "m-learn"}${className ? ` ${className}` : ""}`} aria-labelledby={`${headingId}-name`} data-detail={detailKey} data-label={isCase ? "Case" : "Learn"}>
      <header className="w-h">
        <span className="mchip"><Mark className="g" /></span>
        <h2 id={headingId}><span id={`${headingId}-name`}>{isCase ? "Case" : "Learn"}</span>{selected.length ? <small>{selected.length} {isCase ? "篇" : "个主题"}</small> : null}</h2>
        {selected.length > 0 ? <span className={`pill dot${latestDate === period ? " info" : ""}`}>{latestDate === period ? twoDay ? "本期更新" : "今日更新" : "最近一期"}</span> : null}
        <span className="sp" />
        {selected.length > 0 && hydrated ? (
          <span className="mini-ring">
            <Rings size={34} stroke={5} gap={0} rings={[isCase ? { value: readCount, max: selected.length, color: "coral" } : { value: quizAnswered, max: 5, color: "violet" }]}>
              <span className="ring-c"><b>{isCase ? `${readCount}/${selected.length}` : `${quizAnswered}/5`}</b></span>
            </Rings>
            {isCase ? "已读" : "自测"}
          </span>
        ) : null}
        <div className="learning-card-actions">
          {headerExtra}
          <Link className="ibtn" href={isCase ? "/cases?view=all" : "/learn?view=all"} aria-label={catalogLabel} title={catalogLabel}>
            <List className="i" aria-hidden="true" />
          </Link>
        </div>
      </header>
      {selected.length === 0 ? <DailyLearningAvailability compact /> : <>
        {isDailyRunStalled(daily.run) ? <p className="sub" role="status">更新任务暂时没有响应，已发布内容仍可阅读。</p> : null}
        {latestDate !== period && today ? <p className="sub">{twoDay ? "本期内容尚未就绪，先回看最近一期。" : "今日内容尚未就绪，先回看最近一期。"}</p> : null}
        {issue ? <p className="sub" role="status">{issue}</p> : null}
        {isCase ? (
          <div className="case-rows">
            {selected.map((entry) => {
              const reading = recordOf(entry);
              const figureSource = entry.preview?.sources.find((source) => source.id === entry.preview?.figures[0]?.sourceId);
              return (
                <article key={entry.id} className="case-row">
                  <div className="thumb case-thumb"><LearningFigureViewer figures={entry.preview?.figures ?? []} sources={entry.preview?.sources ?? []} thumbnail /></div>
                  <div>
                    <div className="chips">
                      <time className="date" dateTime={entry.date}>{entry.date}</time>
                      <span className="pill">{ophthalmologySpecialtyLabels[entry.specialty]}</span>
                      {hydrated ? <ReadingBadge kind={kind} status={reading?.status ?? "queued"} bookmarked={reading?.bookmarked} /> : null}
                    </div>
                    <h3 className="tt"><Link href={dailyLearningHref(entry)}>{entry.title}</Link></h3>
                    <p className="en" lang="en">{entry.englishTitle}</p>
                    <div className="row-foot">
                      <span>{entry.preview?.figures[0] ? `${figureSource?.pmcid ? `${figureSource.pmcid} · ` : ""}${entry.preview.figures[0].license ?? ""}` : ""}</span>
                      <Link className="go" href={dailyLearningHref(entry)} aria-label={`精读 ${entry.title}`}>{readingAction(kind, reading?.status)}<ArrowRight className="i" aria-hidden="true" /></Link>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        ) : first ? (
          <>
            <div className="lx-title">
              <div className="chips">
                <time className="date" dateTime={first.date}>{first.date}</time>
                <span className="pill">{ophthalmologySpecialtyLabels[first.specialty]}</span>
                {hydrated ? <ReadingBadge kind={kind} status={recordOf(first)?.status ?? "queued"} bookmarked={recordOf(first)?.bookmarked} /> : null}
              </div>
              <h3 className="tt"><Link href={dailyLearningHref(first)}>{first.title}</Link></h3>
              <p className="en" lang="en">{first.englishTitle}</p>
            </div>
            <LessonPreview entry={first} />
          </>
        ) : null}
        {daily.phase === "error" ? <p className="sub">目录暂未更新，仍显示上次读取的内容。</p> : null}
        {isCase && first?.vocabulary.length ? (
          <section aria-labelledby={`${headingId}-vocabulary`}>
            <p className="vocab-t"><span id={`${headingId}-vocabulary`}>病例词汇</span><span>来自 {first.date} Case 1</span></p>
            <ul className="vchips">{first.vocabulary.map((item) => <li className="vchip" key={item.term}><b lang="en">{item.term}</b><span>{item.meaningZh}</span></li>)}</ul>
          </section>
        ) : null}
        {isCase && hydrated ? (
          <div className="heat-box">
            <p className="heat-h">近 12 周精读<span>本周 {thisWeek} 篇</span></p>
            <div className="heat-body">
              <div role="img" aria-label={`近 12 周 Case 精读完成情况，本周 ${thisWeek} 篇`}><Heat weeks={weeks} color="coral" cell="0.875rem" /></div>
              <div className="heat-meta">
                <span className="heat-stat"><b>{total12Weeks}</b> 篇 · {activeDays12Weeks} 天有记录</span>
                <span className="heat-scale">少<i style={{ background: "var(--bg2)" }} /><i style={{ background: "var(--coral-200)" }} /><i style={{ background: "var(--coral-400)" }} /><i style={{ background: "var(--coral-700)" }} />多</span>
              </div>
            </div>
          </div>
        ) : null}
        {!isCase || cadence ? (
          <footer className="w-foot">
            {!isCase && first ? <Link className="btn btn-sm btn-primary" href={dailyLearningHref(first)} aria-label={`学习 ${first.title}`}>{readingAction(kind, recordOf(first)?.status)}<ArrowRight className="i" aria-hidden="true" /></Link> : null}
            {cadence ? <span>{cadence}</span> : null}
          </footer>
        ) : null}
      </>}
    </section>
  );
}
