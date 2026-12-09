"use client";

import { getWardRoles, wardRoleLabels, type CalendarEvent, type Reminder } from "@ophth-workbench/shared";
import { ChevronRight, Maximize2, Plus } from "lucide-react";
import Link from "next/link";
import { useState, type FormEvent, type ReactNode } from "react";

import { DailyLearningCard } from "@/components/daily-learning-card";
import { CalendarMark, ProjectMark, TodoMark, WardMark } from "@/components/navigation-icons";
import { ReminderItem } from "@/components/reminder-item";
import { Roll } from "@/components/spectrum/roll";
import { useActionToast } from "@/components/spectrum/toasts";
import { DayTimeline, Legend, StackBars, type DayEvent } from "@/components/spectrum/viz";
import { SubmissionTracking, submissionSummary, useSubmissionTracking } from "@/components/submission-tracking";
import { SyncStatusCard } from "@/components/sync-status-card";
import { formatClock, formatShortDate, getLocalIsoDate } from "@/lib/format";
import { shanghaiHours, useNowMinute } from "@/lib/use-now-minute";
import { useWorkbenchDate } from "@/lib/use-workbench-date";
import { useWorkbench } from "@/lib/workbench-store";

import { eventColor } from "./calendar/calendar-view";
import { sortIncompleteReminders } from "./todo-list/todo-view";
import { HomeDetails } from "./home-details";
import { getWardPeriodBounds, shiftDate } from "./ward/ward-data";
import { wardRoleOrder, wardRoleStyles } from "./ward/ward-entry-dialog";

function ExpandButton({ label }: { label: string }) {
  return (
    <button className="w-exp" type="button" aria-label={`展开${label}`} data-expand>
      <Maximize2 className="i" aria-hidden="true" />
    </button>
  );
}

function clock(hours: number) {
  const h = Math.floor(hours);
  const m = Math.round((hours - h) * 60);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

function AgendaCard() {
  const { calendarEvents } = useWorkbench();
  const today = useWorkbenchDate() ?? getLocalIsoDate();
  const nowMinute = useNowMinute();
  const dateOf = (event: CalendarEvent) => getLocalIsoDate(new Date(event.startsAt));
  const todays = calendarEvents.filter((event) => dateOf(event) === today && event.status !== "cancelled")
    .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
  const openToday = todays.filter((event) => event.status === "scheduled");
  const timed = todays.filter((event) => !event.allDay);
  const allDay = todays.filter((event) => event.allDay);
  const upcoming = calendarEvents
    .filter((event) => event.status === "scheduled" && dateOf(event) > today)
    .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))
    .slice(0, 3);
  const nowHours = nowMinute === null ? null : shanghaiHours(nowMinute * 60_000);
  const timedBounds = timed.flatMap((event) => {
    const start = shanghaiHours(event.startsAt);
    const end = event.endsAt ? Math.max(start + 0.25, shanghaiHours(event.endsAt)) : start + 0.75;
    return [start, end];
  });
  if (nowHours !== null && nowHours >= 6 && nowHours <= 23) {
    timedBounds.push(nowHours);
  }
  const minHour = timedBounds.length ? Math.min(...timedBounds) : 8;
  const maxHour = timedBounds.length ? Math.max(...timedBounds) : 18;
  let from = Math.min(16, Math.max(0, Math.floor((minHour - 1) / 2) * 2));
  let to = Math.min(24, Math.ceil((maxHour + 1) / 2) * 2);
  to = Math.min(24, Math.max(to, from + 8));
  if (to - from < 8) {
    from = Math.max(0, to - 8);
  }
  const hourPx = to - from <= 8 ? 32 : to - from <= 12 ? 26 : 22;
  const events: DayEvent[] = timed.map((event) => ({
    id: event.id,
    start: formatClock(event.startsAt),
    end: event.endsAt ? formatClock(event.endsAt) : clock(shanghaiHours(event.startsAt) + 0.75),
    title: event.title,
    color: eventColor(event),
    done: event.status === "done",
    mark: event.isDeadline,
    sub: [event.location, event.status === "done" ? "已完成" : `${formatClock(event.startsAt)}${event.endsAt ? `–${formatClock(event.endsAt)}` : ""}`].filter(Boolean).join(" · "),
  }));

  return (
    <section className="w s5 m-cal" aria-labelledby="agenda-name" data-detail="cal" data-label="日程安排">
      <header className="w-h">
        <span className="mchip"><CalendarMark className="g" /></span>
        <h2 id="agenda-title"><span id="agenda-name">日程安排</span><small>今天 <Roll value={openToday.length} /> 项</small></h2>
        <span className="sp" />
        <Link className="more" href="/calendar">日历<ChevronRight className="i" aria-hidden="true" /></Link>
        <ExpandButton label="日程安排" />
      </header>
      {timed.length ? (
        <div className="day-wrap">
          <DayTimeline from={from} to={to} hourPx={hourPx} now={nowHours !== null && nowHours >= from && nowHours <= to ? clock(nowHours) : null} events={events} />
        </div>
      ) : allDay.length === 0 ? <p className="rec-empty"><span className="empty-dot" aria-hidden="true" />今天没有定时日程</p> : null}
      {allDay.length ? <p className="sub">全天：{allDay.map((event) => `${event.title}${event.status === "done" ? "（已完成）" : ""}`).join(" · ")}</p> : null}
      {upcoming.length ? (
        <div>
          <p className="grp-t">接下来</p>
          <ul className="upnext">
            {upcoming.map((event) => (
              <li key={event.id}>
                <time dateTime={event.startsAt}>{formatShortDate(dateOf(event))}</time>
                <span>{event.title} · {event.allDay ? "全天" : formatClock(event.startsAt)}{event.isDeadline ? " · 截止" : ""}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

function ProjectsCard() {
  const { projects } = useWorkbench();
  const tracking = useSubmissionTracking();
  const manuscripts = submissionSummary(tracking).count;
  const active = projects.filter((project) => !["accepted", "proof", "published"].includes(project.status));
  return (
    <section className="w s7 m-proj" aria-labelledby="projects-name" data-detail="proj" data-label="项目与论文">
      <header className="w-h">
        <span className="mchip"><ProjectMark className="g" /></span>
        <h2 id="projects-title"><span id="projects-name">项目与论文</span><small>{manuscripts ? `${manuscripts} 篇稿件 · ` : ""}{active.length} 个项目</small></h2>
        <span className="sp" />
        <Link className="more" href="/projects" aria-label="查看全部项目与论文">全部<ChevronRight className="i" aria-hidden="true" /></Link>
        <ExpandButton label="项目与论文" />
      </header>
      <SubmissionTracking compact tracking={tracking} />
    </section>
  );
}

function TodoCard() {
  const { addReminder, reminders, removeReminder, restoreReminder, toggleReminder, persistenceStatus } = useWorkbench();
  const [title, setTitle] = useState("");
  const [dueAt, setDueAt] = useState("");
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const notify = useActionToast(persistenceStatus);
  const incomplete = reminders.filter((reminder) => reminder.completedAt === null).slice().sort(sortIncompleteReminders);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const reminder = addReminder({ title, dueAt, location: "" });
    if (!reminder) {
      setError("请填写事项标题和有效的提醒时间后重试。");
      return;
    }
    setTitle("");
    setDueAt("");
    setError("");
    notify({ message: `已添加“${reminder.title}”`, claimsSaved: true });
  }

  function complete(reminder: Reminder) {
    toggleReminder(reminder.id);
    setConfirmingId(null);
    notify({ message: `已完成“${reminder.title}”`, claimsSaved: true, undo: () => toggleReminder(reminder.id) });
    const next = incomplete.find((item) => item.id !== reminder.id);
    window.requestAnimationFrame(() => (document.getElementById(`toggle-${next?.id}`) ?? document.getElementById("new-reminder-title"))?.focus());
  }

  function remove(reminder: Reminder) {
    const removed = removeReminder(reminder.id);
    setConfirmingId(null);
    if (!removed) return;
    notify({
      message: `已删除“${removed.title}”`,
      claimsSaved: true,
      focusUndo: true,
      undo: () => {
        const restored = restoreReminder(removed);
        notify(restored ? { message: `已恢复“${removed.title}”`, claimsSaved: true } : { message: `“${removed.title}”已经存在`, tone: "warn" });
        window.requestAnimationFrame(() => (document.getElementById(`toggle-${removed.id}`) ?? document.getElementById("new-reminder-title"))?.focus());
      },
    });
  }

  return (
    <section className="w s5 m-todo" aria-labelledby="todo-list-name" data-detail="todo" data-label="Todo List">
      <header className="w-h">
        <span className="mchip"><TodoMark className="g" /></span>
        <h2 id="todo-list-title"><span id="todo-list-name">Todo List</span><small><output aria-live="polite"><Roll value={incomplete.length} /> 项未完成</output></small></h2>
        <span className="sp" />
        <Link className="more" href="/todo-list" aria-label="查看全部待办">全部<ChevronRight className="i" aria-hidden="true" /></Link>
        <ExpandButton label="Todo List" />
      </header>
      {incomplete.length ? (
        <ul className="ht-list">
          {incomplete.map((reminder) => (
            <ReminderItem
              key={reminder.id}
              reminder={reminder}
              density="compact"
              showMetadata={false}
              confirmingDelete={confirmingId === reminder.id}
              onToggle={() => complete(reminder)}
              onRequestDelete={() => setConfirmingId(reminder.id)}
              onCancelDelete={() => setConfirmingId(null)}
              onConfirmDelete={() => remove(reminder)}
            />
          ))}
        </ul>
      ) : <p className="rec-empty"><span className="empty-dot" aria-hidden="true" />暂无未完成事项</p>}
      <form className="composer" onSubmit={submit}>
        <Plus className="i" aria-hidden="true" />
        <label className="vh" htmlFor="new-reminder-title">新建提醒事项</label>
        <input className="grow" id="new-reminder-title" type="text" value={title} maxLength={160} placeholder="新建提醒事项" onChange={(event) => setTitle(event.target.value)} />
        <label className="vh" htmlFor="new-reminder-due-at">提醒时间</label>
        <input id="new-reminder-due-at" type="datetime-local" value={dueAt} onChange={(event) => setDueAt(event.target.value)} />
        <button className="btn btn-sm btn-soft" type="submit" disabled={!title.trim()} aria-label="添加提醒事项">添加</button>
      </form>
      {error ? <p className="field-error" role="alert">{error}</p> : null}
    </section>
  );
}

function WardCard() {
  const { wardEncounters } = useWorkbench();
  const today = useWorkbenchDate() ?? getLocalIsoDate();
  const week = getWardPeriodBounds(today, "week");
  const days = Array.from({ length: 7 }, (_, i) => shiftDate(week.start, i));
  const weekRecords = wardEncounters.filter((item) => item.date >= week.start && item.date <= week.end);
  const roleCount = (records: typeof wardEncounters, role: (typeof wardRoleOrder)[number]) => records.filter((item) => getWardRoles(item).includes(role)).length;
  const latest = wardEncounters.slice().sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)).slice(0, 4);
  const perDay = days.map((day) => weekRecords.filter((item) => item.date === day));
  const usedRoles = wardRoleOrder.filter((role) => roleCount(weekRecords, role) > 0);
  const legendRoles = usedRoles.length ? usedRoles : wardRoleOrder.slice(0, 3);

  return (
    <section className="w s7 m-ward" aria-labelledby="patients-name" data-detail="ward" data-label="近期收病人">
      <header className="w-h">
        <span className="mchip"><WardMark className="g" /></span>
        <h2 id="patients-title"><span id="patients-name">近期收病人</span><small>本周 <Roll value={weekRecords.length} /> 例</small></h2>
        <span className="sp" />
        <Link className="more" href="/ward">病房<ChevronRight className="i" aria-hidden="true" /></Link>
        <ExpandButton label="近期收病人" />
      </header>
      <div className="pat-grid">
        <div className="pat-viz">
          <StackBars
            height={104}
            keys={days}
            labels={["一", "二", "三", "四", "五", "六", "日"]}
            highlight={days.indexOf(today)}
            max={Math.max(3, ...perDay.map((items) => items.reduce((sum, item) => sum + getWardRoles(item).length, 0)))}
            series={wardRoleOrder.map((role) => ({ name: wardRoleLabels[role], color: wardRoleStyles[role].color, values: perDay.map((items) => roleCount(items, role)) }))}
            totals={perDay.map((items) => items.length)}
            ariaLabel="本周每天按角色的病例数"
          />
          <Legend items={legendRoles.map((role) => ({ label: <>{wardRoleLabels[role]} <b><Roll value={roleCount(weekRecords, role)} /></b></>, color: wardRoleStyles[role].color }))} />
        </div>
        {latest.length ? (
          <ul className="rows-sm" aria-label={`近期患者名单，显示最近 ${latest.length} 条`}>
            {latest.map((encounter) => (
              <li key={encounter.id}>
                <time dateTime={encounter.date}>{formatShortDate(encounter.date)}</time>
                <span className="nm"><b>{encounter.patientName}</b><span>{encounter.primaryDiagnosis}</span></span>
                <span className="pill mod">{getWardRoles(encounter).map((role) => wardRoleLabels[role]).join(" / ")}</span>
              </li>
            ))}
          </ul>
        ) : <p className="rec-empty"><span className="empty-dot" aria-hidden="true" />暂无近期患者记录</p>}
      </div>
    </section>
  );
}

function HomeGrid({ children }: { children: ReactNode }) {
  return <div className="grid home-grid">{children}</div>;
}

export default function TodayPage() {
  const { hydrated } = useWorkbench();

  if (!hydrated) {
    return (
      <div className="route-state" aria-busy="true" role="status">
        <span className="loading-line loading-line--title" />
        <span className="loading-block" />
        <span className="visually-hidden">正在读取今日工作台</span>
      </div>
    );
  }

  return (
    <HomeDetails>
      <h1 className="visually-hidden">今日概览</h1>
      <HomeGrid>
        <DailyLearningCard kind="case" className="s5" detailKey="case" headerExtra={<ExpandButton label="Case" />} />
        <DailyLearningCard kind="lesson" className="s7" detailKey="learn" headerExtra={<ExpandButton label="Learn" />} />
        <AgendaCard />
        <ProjectsCard />
        <TodoCard />
        <WardCard />
        <section className="w s12 sync m-set" aria-labelledby="sync-title">
          <SyncStatusCard headingId="sync-title" />
        </section>
      </HomeGrid>
    </HomeDetails>
  );
}
