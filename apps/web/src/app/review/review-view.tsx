"use client";

import {
  getWardRoles, inboxItemKindLabels, inboxItemKinds, projectStatusLabels, wardDiagnosisCategoryLabels, wardRoleLabels,
} from "@ophth-workbench/shared";
import { Activity, ArrowRight, ArrowUpRight, BookOpen, Download, Flag } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { useDailyLearning } from "@/components/daily-learning-provider";
import { CalendarMark, CaseMark, InboxMark, LearnMark, ProjectMark, ReviewMark, WardMark } from "@/components/navigation-icons";
import { Capsule } from "@/components/spectrum/capsule";
import { Roll } from "@/components/spectrum/roll";
import { useActionToast } from "@/components/spectrum/toasts";
import { Donut, HBars, Legend, StackBars } from "@/components/spectrum/viz";
import { projectPhase, projectPhases } from "@/components/submission-tracking";
import { formatShortDate, getLocalIsoDate } from "@/lib/format";
import { projectStatusTone } from "@/lib/project-status";
import { resolveReadingContent } from "@/lib/reading-content";
import { useWorkbenchDate } from "@/lib/use-workbench-date";
import { useWorkbench } from "@/lib/workbench-store";

import { eventColor } from "../calendar/calendar-view";
import { inboxKindStyles } from "../inbox/inbox-view";
import { wardRoleOrder, wardRoleStyles } from "../ward/ward-entry-dialog";
import { categoryColors, categoryOrder } from "../ward/ward-view";
import { createReviewText, getReviewPeriod, isReviewDate, selectReviewReadings, selectReviewWard, shiftReviewDate } from "./review-data";
import { downloadReviewText } from "./review-download";

type Pick = "now" | "prev" | "prev2" | "custom";
const picks: readonly { value: Exclude<Pick, "custom">; label: string; back: number }[] = [
  { value: "now", label: "截至今天", back: 0 },
  { value: "prev", label: "前七天", back: 7 },
  { value: "prev2", label: "再前七天", back: 14 },
];

const toneToPill: Record<string, string> = { warning: "warn", success: "ok", info: "info", neutral: "" };
const weekdayShort = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];

function md(date: string) {
  return `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`;
}

function level(n: number) {
  return n >= 3 ? "l3" : n === 2 ? "l2" : n === 1 ? "l1" : "";
}

export function ReviewView() {
  const { hydrated, persistenceStatus, wardEncounters, inboxItems, calendarEvents, projects, readingRecords, personalEntries, reminders } = useWorkbench();
  const daily = useDailyLearning();
  const today = useWorkbenchDate() ?? getLocalIsoDate();
  const [selectedEnd, setSelectedEnd] = useState<string | null>(null);
  const [dateError, setDateError] = useState("");
  const [exportError, setExportError] = useState("");
  const notify = useActionToast(persistenceStatus);
  const endDate = selectedEnd && selectedEnd < today ? selectedEnd : today;
  const period = getReviewPeriod(endDate);
  const days = Array.from({ length: 7 }, (_, i) => shiftReviewDate(period.start, i));
  const weekWard = selectReviewWard(wardEncounters, period);
  const pendingInbox = inboxItems.filter((item) => item.status === "unprocessed");
  const weekReadings = selectReviewReadings(readingRecords, period);
  const lessonsDone = weekReadings.filter((item) => item.kind === "lesson");
  const casesDone = weekReadings.filter((item) => item.kind === "case");
  const doneOn = (kind: "lesson" | "case", day: string) => weekReadings.filter((item) => item.kind === kind && item.completedAt && getLocalIsoDate(new Date(item.completedAt)) === day).length;
  const wardPerDay = days.map((day) => weekWard.filter((item) => item.date === day).length);
  const capturedPerDay = days.map((day) => inboxItems.filter((item) => getLocalIsoDate(new Date(item.capturedAt)) === day).length);
  const lessonPerDay = days.map((day) => doneOn("lesson", day));
  const casePerDay = days.map((day) => doneOn("case", day));
  const rhythmMax = Math.max(4, ...days.map((_, i) => wardPerDay[i]! + capturedPerDay[i]! + lessonPerDay[i]! + casePerDay[i]!));
  const roleTotals = wardRoleOrder.map((role) => ({ role, count: weekWard.filter((item) => getWardRoles(item).includes(role)).length }));
  const categoryRows = categoryOrder
    .filter((category) => wardEncounters.some((item) => item.diagnosisCategory === category))
    .map((category) => ({ label: wardDiagnosisCategoryLabels[category], value: weekWard.filter((item) => item.diagnosisCategory === category).length, color: categoryColors[category] }));
  const activeProjects = projects.filter((project) => !["accepted", "proof", "published"].includes(project.status));
  const activeProject = activeProjects[0];
  const lessonCandidates = [
    ...daily.entries
      .filter((entry) => entry.kind === "lesson" && entry.date <= today)
      .sort((a, b) => b.date.localeCompare(a.date))
      .map((entry) => ({ id: entry.id, title: entry.title, href: `/learn/daily/${entry.id}`, hasQuiz: true })),
    ...personalEntries
      .filter((entry) => entry.kind === "lesson")
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map((entry) => ({ id: entry.id, title: entry.title, href: `/learn/notes/${encodeURIComponent(entry.id)}`, hasQuiz: false })),
  ];
  const lessonStatus = (id: string) => readingRecords.find((record) => record.kind === "lesson" && record.contentId === id)?.status ?? "queued";
  const nextLesson = lessonCandidates.find((lesson) => lessonStatus(lesson.id) === "in-progress")
    ?? lessonCandidates.find((lesson) => lessonStatus(lesson.id) !== "completed")
    ?? null;
  const nextEvents = calendarEvents
    .filter((event) => event.status === "scheduled" && getLocalIsoDate(new Date(event.startsAt)) >= today)
    .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))
    .slice(0, 3);
  const pick: Pick = picks.find((p) => (p.back === 0 ? endDate === today : endDate === shiftReviewDate(today, -p.back)))?.value ?? "custom";
  const kindCounts = inboxItemKinds.map((kind) => ({ kind, count: pendingInbox.filter((item) => item.kind === kind).length })).filter((k) => k.count > 0);

  function changePeriod(date: string | null) {
    if (date !== null && (!isReviewDate(date) || date < "0001-01-07" || date > today)) {
      setDateError("请选择不晚于今天的完整日期。");
      return;
    }
    setSelectedEnd(date);
    setDateError("");
  }

  function exportReview() {
    if (!hydrated) return;
    try {
      downloadReviewText(createReviewText({ period, readings: readingRecords, personalEntries, wardEncounters, projects, inboxItems, reminders, calendarEvents, today }),
        `ophth-review-${period.start}-to-${period.end}.txt`);
      setExportError("");
      notify(`已生成 ${period.start} 至 ${period.end} 的回顾文件`);
    } catch {
      // 失败要留在页面上，直到重试成功；提示条几秒后就消失。
      setExportError("回顾文件未能导出，请重试。");
    }
  }

  const dots = (values: readonly number[], label: string) => (
    <span className="wdots" role="img" aria-label={label}>
      {values.map((v, i) => <i key={days[i]} className={`${level(v)}${days[i] === today ? " now" : ""}`.trim() || undefined} />)}
    </span>
  );

  return (
    <div className="page m-rev">
      <header className="ph">
        <span className="mchip mchip-lg"><ReviewMark className="g" /></span>
        <div className="ph-t"><h1>回顾</h1></div>
        {hydrated ? (
          <Capsule
            label="回顾范围"
            value={pick}
            always
            options={picks.map((p) => {
              const end = shiftReviewDate(today, -p.back);
              return { value: p.value, label: p.label, sub: `${md(shiftReviewDate(end, -6))} – ${md(end)}` };
            })}
            face={{ title: endDate === today ? "本次回顾" : "回顾", sub: `${md(period.start)} – ${md(period.end)} · 7 天` }}
            onChange={(value) => {
              const p = picks.find((x) => x.value === value);
              if (p) changePeriod(p.back === 0 ? null : shiftReviewDate(today, -p.back));
            }}
            step={{
              prevLabel: "前七天",
              nextLabel: "后七天",
              canPrev: endDate >= "0001-01-14",
              canNext: endDate < today,
              onStep: (direction) => {
                const next = shiftReviewDate(endDate, direction * 7);
                changePeriod(next >= today ? null : next);
              },
            }}
            extras={[{
              key: "end",
              kind: "date",
              aria: "回顾截至日期",
              text: `截至 ${md(endDate)}`,
              value: endDate,
              onChange: (value) => { if (value) changePeriod(value === today ? null : value); },
            }]}
          />
        ) : null}
        <span className="sp" />
        <div className="ph-act">
          <button className="btn btn-primary" type="button" disabled={!hydrated} onClick={exportReview}><Download className="i" aria-hidden="true" />导出回顾</button>
        </div>
      </header>
      {dateError ? <p className="field-error" role="alert">{dateError}</p> : null}
      {exportError ? <p className="field-error" role="alert">{exportError}</p> : null}

      {!hydrated ? (
        <section className="w" role="status" aria-live="polite">
          <span className="sk" style={{ height: "1.25rem", width: "30%" }} />
          <span className="sk" style={{ height: "8rem" }} />
          <span className="vh">正在读取本周回顾</span>
        </section>
      ) : (
        <>
          <p className="vh" aria-live="polite">{`${endDate === today ? "本次回顾" : "历史回顾"} ${period.start} 至 ${period.end}，含截至日期，共 7 天`}</p>
          {persistenceStatus !== "saved" ? <div className="notice">当前有未保存的更改；导出回顾使用当前页面中的记录。</div> : null}

          <section className="kpis" aria-label="本周摘要">
            <div className="kpi m-learn">
              <span className="k"><LearnMark className="g" />已完成主题</span>
              <span className="v"><Roll value={lessonsDone.length} /></span>
              {dots(lessonPerDay, `七天内每天完成的主题：${lessonPerDay.join("、")}`)}
            </div>
            <div className="kpi m-case">
              <span className="k"><CaseMark className="g" />已精读病例</span>
              <span className="v"><Roll value={casesDone.length} /></span>
              {dots(casePerDay, `七天内每天完成的精读：${casePerDay.join("、")}`)}
            </div>
            <div className="kpi m-ward">
              <span className="k"><WardMark className="g" />病房记录</span>
              <span className="v"><Roll value={weekWard.length} /></span>
              {dots(wardPerDay, `七天内每天的病房记录：${wardPerDay.join("、")}`)}
            </div>
            <div className="kpi m-inbox">
              <span className="k"><InboxMark className="g" />收件箱当前待整理</span>
              <span className="v"><Roll value={pendingInbox.length} /></span>
              {kindCounts.length ? (
                <span className="pipe kind-pipe" role="img" aria-label={kindCounts.map(({ kind, count }) => `${inboxItemKindLabels[kind]} ${count}`).join("、")}>
                  {kindCounts.map(({ kind, count }) => <i key={kind} style={{ flex: count, background: `var(--${inboxKindStyles[kind].color})` }} />)}
                </span>
              ) : null}
            </div>
          </section>

          <div className="grid">
            <section className="w s8" aria-labelledby="rv-rhythm">
              <header className="w-h">
                <span className="mchip"><Activity className="i" aria-hidden="true" /></span>
                <h2 id="rv-rhythm">七天节奏</h2>
                <span className="sp" />
                <Legend items={[
                  { label: "Ward 记录", color: "teal-500" },
                  { label: "收集记录", color: "sky-400" },
                  { label: "完成学习", color: "violet-500" },
                  { label: "完成精读", color: "coral-500" },
                ]} />
              </header>
              <StackBars
                height={250}
                keys={days}
                labels={days.map((day) => `${weekdayShort[new Date(`${day}T12:00:00Z`).getUTCDay()]} ${md(day)}`)}
                highlight={days.indexOf(today)}
                max={rhythmMax}
                series={[
                  { name: "Ward 记录", color: "teal-500", values: wardPerDay },
                  { name: "收集记录", color: "sky-400", values: capturedPerDay },
                  { name: "完成学习", color: "violet-500", values: lessonPerDay },
                  { name: "完成精读", color: "coral-500", values: casePerDay },
                ]}
                ariaLabel="七天内每天的病房记录、收集记录与完成数"
              />
            </section>

            <section className="w w-tint s4" aria-labelledby="next-week-title">
              <header className="w-h"><span className="mchip mchip-solid"><Flag className="i" aria-hidden="true" /></span><h2 id="next-week-title">下周三件事</h2></header>
              <ol className="next3">
                <li><span>1</span><p>{activeProject?.nextAction ?? "为科研项目设置下一步"}{activeProject ? <small className="m-proj"><i />{activeProject.shortCode}</small> : null}</p></li>
                <li><span>2</span><p>{nextLesson ? <Link href={nextLesson.href}>{nextLesson.hasQuiz ? `完成「${nextLesson.title}」学习与自测` : `继续学习「${nextLesson.title}」`}</Link> : lessonCandidates.length > 0 ? "回看已完成主题的笔记与自测" : <Link href="/learn">在疾病学习库选一个主题</Link>}</p></li>
                <li><span>3</span><p>{pendingInbox.length > 0 ? `整理 ${pendingInbox.length} 条收件箱记录` : "保持收件箱清空"}</p></li>
              </ol>
              <div className="w-foot rv-foot"><Link className="more" href="/calendar">在日历中安排<ArrowUpRight className="i" aria-hidden="true" /></Link></div>
            </section>

            <section className="w s7 m-proj" aria-labelledby="research-review-name">
              <header className="w-h"><span className="mchip"><ProjectMark className="g" /></span><h2 id="research-review-title"><span id="research-review-name">科研推进</span><small>当前状态</small></h2><span className="sp" /><Link className="more" href="/projects">打开项目<ArrowRight className="i" aria-hidden="true" /></Link></header>
              {projects.length ? (
                <ul className="rv-proj">
                  {projects.map((project) => {
                    const phase = projectPhase(project.status);
                    const tone = toneToPill[projectStatusTone(project.status, Boolean(project.blocker))] ?? "";
                    return (
                      <li key={project.id}>
                        <div className="hd"><span className="jr">{project.shortCode}</span><b>{project.name}</b><span className={`pill${tone ? ` ${tone}` : ""}`}>{projectStatusLabels[project.status]}</span></div>
                        <p>{project.nextAction}</p>
                        <div className="phases" aria-hidden="true">
                          {projectPhases.map((p, i) => (
                            <span key={p.label} className={i === phase.index ? "on" : undefined}><i><b style={{ width: `${i < phase.index ? 100 : i === phase.index ? Math.round(phase.fill * 100) : 0}%` }} /></i>{p.label}</span>
                          ))}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              ) : <p className="rec-empty"><span className="empty-dot" aria-hidden="true" />还没有科研项目。<Link href="/projects">建立第一个项目</Link></p>}
            </section>

            <section className="w s5 m-ward" aria-labelledby="ward-review-name">
              <header className="w-h"><span className="mchip"><WardMark className="g" /></span><h2 id="ward-review-title"><span id="ward-review-name">病房工作量</span><small><Roll value={weekWard.length} /> 条</small></h2><span className="sp" /><Link className="more" href="/ward">查看记录<ArrowRight className="i" aria-hidden="true" /></Link></header>
              {weekWard.length ? (
                <>
                  <p className="grp-t">参与角色</p>
                  <div className="ward-dist">
                    <Donut size={116} stroke={16} parts={roleTotals.map(({ role, count }) => ({ value: count, color: wardRoleStyles[role].color }))}>
                      <span className="ring-c"><b><Roll value={weekWard.length} /></b><small>条</small></span>
                    </Donut>
                    <ul className="role-list" aria-label="七天内的参与角色构成">
                      {roleTotals.map(({ role, count }) => <li key={role} className={wardRoleStyles[role].className}><span className="pill role">{wardRoleLabels[role]}</span><b><Roll value={count} /> 条</b></li>)}
                    </ul>
                  </div>
                  <p className="grp-t">诊断分类</p>
                  <HBars rows={categoryRows} />
                </>
              ) : <p className="rec-empty"><span className="empty-dot" aria-hidden="true" />所选七天没有病房记录</p>}
            </section>

            <section className="w s7 m-learn" aria-labelledby="learning-review-title">
              <header className="w-h"><span className="mchip"><LearnMark className="g" /></span><h2 id="learning-review-title">学习积累</h2></header>
              {weekReadings.length ? (
                <ul className="rows-sm rv-reads">
                  {weekReadings.map((record) => {
                    const content = resolveReadingContent(record, personalEntries);
                    if (!content) return null;
                    return (
                      <li key={record.id} className={record.kind === "case" ? "m-case" : "m-learn"}>
                        <time>{formatShortDate(getLocalIsoDate(new Date(record.completedAt!)))}</time>
                        <span className="nm"><b><Link href={content.href}>{content.title}</Link></b>{record.note ? <span>{record.note}</span> : null}</span>
                        <span className="pill mod">{record.kind === "case" ? "病例精读" : "疾病学习"}</span>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <div className="empty rv-empty">
                  <div className="empty-art" aria-hidden="true"><i /><i /><i><BookOpen className="i" /></i></div>
                  <h3>所选七天没有完成的阅读</h3>
                  <Link className="btn btn-soft" href="/learn">选择一个学习主题<ArrowRight className="i" aria-hidden="true" /></Link>
                </div>
              )}
              <p className="sub">按最近完成日期统计。重新打开的内容在再次完成后计入。</p>
            </section>

            <section className="w s5 m-cal" aria-labelledby="coming-title">
              <header className="w-h"><span className="mchip"><CalendarMark className="g" /></span><h2 id="coming-title">接下来</h2><span className="sp" /><Link className="more" href="/calendar">打开日程<ArrowRight className="i" aria-hidden="true" /></Link></header>
              {nextEvents.length ? (
                <ul className="upnext up-dot">
                  {nextEvents.map((event) => (
                    <li key={event.id}>
                      <time>{md(getLocalIsoDate(new Date(event.startsAt)))}</time>
                      <span className={`x-${eventColor(event)}`}><i />{event.title}{event.location ? <small className="muted"> · {event.location}</small> : null}</span>
                    </li>
                  ))}
                </ul>
              ) : <p className="rec-empty"><span className="empty-dot" aria-hidden="true" />暂无后续日程</p>}
            </section>
          </div>
        </>
      )}
    </div>
  );
}
