"use client";

import {
  calendarEventStatusLabels,
  calendarEventTypeLabels,
  calendarEventTypes,
  type CalendarEvent,
  type CalendarEventStatus,
  type CalendarEventType,
} from "@ophth-workbench/shared";
import {
  BookOpen, CalendarClock, CalendarDays, CalendarPlus, Check, ChevronLeft, ChevronRight, DatabaseBackup, Flag, MapPin,
  RefreshCcw, RotateCcw, Send, Stethoscope, Trash2, X,
} from "lucide-react";
import { useCallback, useMemo, useRef, useState, type CSSProperties, type FormEvent } from "react";

import { DialogPortal } from "@/components/dialog-portal";
import { CalendarMark } from "@/components/navigation-icons";
import { Capsule } from "@/components/spectrum/capsule";
import { Roll } from "@/components/spectrum/roll";
import { useActionToast } from "@/components/spectrum/toasts";
import { daysBetween, formatClock, formatShortDate, getLocalIsoDate } from "@/lib/format";
import { isIsoDate } from "@/lib/snapshot-schema";
import { shanghaiHours, useNowMinute } from "@/lib/use-now-minute";
import { useDialog } from "@/lib/use-dialog";
import { useWorkbenchDate } from "@/lib/use-workbench-date";
import { useWorkbench, type AddCalendarEventInput } from "@/lib/workbench-store";

type AgendaFilter = "upcoming" | "deadline" | "all";

const agendaFilters: readonly { value: AgendaFilter; label: string }[] = [
  { value: "upcoming", label: "接下来" },
  { value: "deadline", label: "截止事项" },
  { value: "all", label: "全部" },
];

/** 事件类型的颜色（周视图、清单图标）。截止类统一用琥珀。 */
export const eventTypeColors: Record<CalendarEventType, string> = {
  schedule: "sky",
  deadline: "amber",
  "submission-reminder": "indigo",
  "revision-countdown": "amber",
  "ward-task": "teal",
  "learning-task": "violet",
  "recurring-review": "berry",
  "backup-check": "slate",
};

export function eventColor(event: CalendarEvent) {
  return event.isDeadline ? "amber" : eventTypeColors[event.type];
}

export function EventTypeIcon({ type }: { type: CalendarEventType }) {
  switch (type) {
    case "deadline":
    case "revision-countdown": return <Flag className="i" aria-hidden="true" />;
    case "submission-reminder": return <Send className="i" aria-hidden="true" />;
    case "ward-task": return <Stethoscope className="i" aria-hidden="true" />;
    case "learning-task": return <BookOpen className="i" aria-hidden="true" />;
    case "recurring-review": return <RefreshCcw className="i" aria-hidden="true" />;
    case "backup-check": return <DatabaseBackup className="i" aria-hidden="true" />;
    default: return <CalendarClock className="i" aria-hidden="true" />;
  }
}

function shiftDate(date: string, amount: number) {
  const shifted = new Date(`${date}T12:00:00+08:00`);
  shifted.setUTCDate(shifted.getUTCDate() + amount);
  return getLocalIsoDate(shifted);
}

export function getEventDate(event: CalendarEvent) {
  return getLocalIsoDate(new Date(event.startsAt));
}

function relativeDay(date: string, today: string) {
  const distance = daysBetween(today, date);
  if (distance === 0) return "今天";
  if (distance === 1) return "明天";
  if (distance === -1) return "昨天";
  if (distance > 1) return `${distance} 天后`;
  return `${Math.abs(distance)} 天前`;
}

const weekdayNames = ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"];
const weekdayShort = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];

function weekday(date: string) {
  return new Date(`${date}T12:00:00Z`).getUTCDay();
}

function longDay(date: string) {
  return `${Number(date.slice(5, 7))}月${Number(date.slice(8, 10))}日 ${weekdayNames[weekday(date)]}`;
}

function clock(hours: number) {
  const h = Math.floor(hours);
  const m = Math.round((hours - h) * 60);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/* ---------- 周视图：7 列 × 按小时，每小时 2.5rem；重叠的事件并排 ---------- */
type Block = { event: CalendarEvent; start: number; end: number; lane: number; lanes: number };

function layoutDay(events: readonly CalendarEvent[]): Block[] {
  const blocks = events
    .filter((event) => !event.allDay && event.status !== "cancelled")
    .map((event) => {
      const start = shanghaiHours(event.startsAt);
      const end = event.endsAt ? Math.max(start + 0.25, shanghaiHours(event.endsAt)) : start + 0.75;
      return { event, start, end, lane: 0, lanes: 1 };
    })
    .sort((a, b) => a.start - b.start || b.end - a.end);
  // 先按“相互重叠”分组，组内按先后放进第一条空闲的车道。
  let cluster: Block[] = [];
  let clusterEnd = -1;
  const flush = () => {
    const lanes = Math.max(1, ...cluster.map((b) => b.lane + 1));
    cluster.forEach((b) => { b.lanes = lanes; });
    cluster = [];
  };
  blocks.forEach((block) => {
    if (block.start >= clusterEnd && cluster.length) flush();
    const laneEnds: number[] = [];
    cluster.forEach((b) => { laneEnds[b.lane] = Math.max(laneEnds[b.lane] ?? 0, b.end); });
    let lane = laneEnds.findIndex((end) => end <= block.start);
    if (lane < 0) lane = laneEnds.length;
    block.lane = lane;
    cluster.push(block);
    clusterEnd = Math.max(clusterEnd, block.end);
  });
  if (cluster.length) flush();
  return blocks;
}

function MiniCalendar({ month, today, events, selectedDate, onMonth, onPick }: {
  month: string;
  today: string;
  events: readonly CalendarEvent[];
  selectedDate: string | null;
  onMonth: (direction: -1 | 1) => void;
  onPick: (date: string) => void;
}) {
  const first = `${month}-01`;
  const lead = (weekday(first) + 6) % 7;
  const start = shiftDate(first, -lead);
  const daysInMonth = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
  const weeks = Math.ceil((lead + daysInMonth) / 7);
  const cells = Array.from({ length: weeks * 7 }, (_, i) => shiftDate(start, i));
  const open = events.filter((event) => event.status === "scheduled");
  return (
    <section className="w s3 mini-cal-card" aria-labelledby="cal-month-h">
      <header className="w-h">
        <h2 id="cal-month-h">{`${month.slice(0, 4)} 年 ${Number(month.slice(5, 7))} 月`}</h2>
        <span className="sp" />
        <button className="ibtn" type="button" aria-label="上个月" onClick={() => onMonth(-1)}><ChevronLeft className="i" aria-hidden="true" /></button>
        <button className="ibtn" type="button" aria-label="下个月" onClick={() => onMonth(1)}><ChevronRight className="i" aria-hidden="true" /></button>
      </header>
      <div className="mini-cal" role="group" aria-label={`${month.slice(0, 4)} 年 ${Number(month.slice(5, 7))} 月，点日期只看那一天`}>
        {["一", "二", "三", "四", "五", "六", "日"].map((d) => <span key={d} className="dow" aria-hidden="true">{d}</span>)}
        {cells.map((date) => {
          const dayEvents = open.filter((event) => getEventDate(event) === date);
          const cls = [
            date.slice(0, 7) !== month ? "out" : "",
            date === today ? "today" : "",
            dayEvents.some((e) => e.isDeadline) ? "dl" : dayEvents.length ? "ev" : "",
            selectedDate === date ? "sel" : "",
          ].filter(Boolean).join(" ");
          return (
            <button
              key={date}
              type="button"
              className={cls || undefined}
              aria-pressed={selectedDate === date}
              aria-label={`${formatShortDate(date)}，${dayEvents.length} 项日程`}
              onClick={() => onPick(date)}
            >
              {Number(date.slice(8, 10))}
            </button>
          );
        })}
      </div>
    </section>
  );
}

export function CalendarView() {
  const { addCalendarEvent, calendarEvents, hydrated, updateCalendarEvent, updateCalendarStatus, removeCalendarEvent, restoreCalendarEvent, persistenceStatus } = useWorkbench();
  const today = useWorkbenchDate() ?? getLocalIsoDate();
  const nowMinute = useNowMinute();
  const [filter, setFilter] = useState<AgendaFilter>("upcoming");
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [month, setMonth] = useState<string | null>(null);
  const [weekOffset, setWeekOffset] = useState(0);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<CalendarEvent | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CalendarEvent | null>(null);
  const [actionError, setActionError] = useState("");
  const notify = useActionToast(persistenceStatus);
  const closeForm = useCallback(() => { setIsFormOpen(false); setEditingEvent(null); }, []);
  const closeDelete = useCallback(() => setDeleteTarget(null), []);
  const shownMonth = month ?? today.slice(0, 7);

  const sortedEvents = useMemo(() => [...calendarEvents].sort((l, r) => Date.parse(l.startsAt) - Date.parse(r.startsAt)), [calendarEvents]);

  const matches = useCallback((event: CalendarEvent, f: AgendaFilter, date: string | null) => {
    if (date && getEventDate(event) !== date) return false;
    if (f === "all") return true;
    if (event.status !== "scheduled" || getEventDate(event) < today) return false;
    return f === "deadline" ? event.isDeadline : true;
  }, [today]);

  const visibleEvents = useMemo(() => sortedEvents.filter((event) => matches(event, filter, selectedDate)), [filter, matches, selectedDate, sortedEvents]);
  const count = (f: AgendaFilter) => sortedEvents.filter((event) => matches(event, f, selectedDate)).length;

  const grouped = useMemo(() => {
    const groups = new Map<string, CalendarEvent[]>();
    visibleEvents.forEach((event) => {
      const date = getEventDate(event);
      groups.set(date, [...(groups.get(date) ?? []), event]);
    });
    return Array.from(groups.entries());
  }, [visibleEvents]);

  const open = sortedEvents.filter((event) => event.status === "scheduled");
  const todayOpen = open.filter((event) => getEventDate(event) === today);
  const doneToday = sortedEvents.filter((event) => getEventDate(event) === today && event.status === "done");
  const todayTotal = todayOpen.length + doneToday.length;
  const todayDonePct = todayTotal > 0 ? Math.round((doneToday.length / todayTotal) * 100) : 0;
  const nextSevenDays = Array.from({ length: 7 }, (_, i) => shiftDate(today, i));
  const weekEnd = nextSevenDays[6]!;
  const weekOpen = open.filter((event) => { const d = getEventDate(event); return d >= today && d <= weekEnd; });
  const nextSevenCounts = nextSevenDays.map((day) => weekOpen.filter((event) => getEventDate(event) === day).length);
  const maxNextSevenCount = Math.max(1, ...nextSevenCounts);
  const deadlines = open.filter((event) => event.isDeadline && getEventDate(event) >= today);
  const nextDeadline = deadlines[0] ?? null;
  const nextDeadlineSub = nextDeadline
    ? `最近：${getEventDate(nextDeadline) === today ? "今天" : formatShortDate(getEventDate(nextDeadline))} ${nextDeadline.allDay ? "全天" : formatClock(nextDeadline.startsAt)}`
    : null;

  // 周视图：默认今天起 7 天，可按周切换；时间范围默认 07:00–22:00，有更早或更晚的事件时向外扩。
  const weekStart = shiftDate(today, weekOffset * 7);
  const weekRangeEnd = shiftDate(weekStart, 6);
  const weekDays = Array.from({ length: 7 }, (_, i) => shiftDate(weekStart, i));
  const weekEvents = sortedEvents.filter((event) => { const d = getEventDate(event); return d >= weekStart && d <= weekRangeEnd; });
  const dayBlocks = weekDays.map((day) => layoutDay(weekEvents.filter((event) => getEventDate(event) === day)));
  const allBlocks = dayBlocks.flat();
  const from = Math.min(7, ...allBlocks.map((b) => Math.floor(b.start)));
  const to = Math.max(22, ...allBlocks.map((b) => Math.ceil(b.end)));
  const hourRem = 2.5;
  const nowHours = nowMinute === null ? null : shanghaiHours(nowMinute * 60_000);
  const typesInWeek = [...new Set(weekEvents.filter((e) => !e.allDay && e.status !== "cancelled").map((e) => (e.isDeadline ? "deadline" : e.type)))];

  function pickDate(date: string) {
    const next = selectedDate === date ? null : date;
    setSelectedDate(next);
    if (next) setFilter("all");
  }

  function changeStatus(event: CalendarEvent, status: CalendarEventStatus) {
    if (!hydrated) return;
    const previous = event.status;
    if (!updateCalendarStatus(event.id, status)) {
      setActionError("未能更新这项日程，请重试。");
      return;
    }
    setActionError("");
    notify({
      message: `${status === "done" ? "已完成" : status === "cancelled" ? "已取消" : "已重新安排"}：${event.title}`,
      claimsSaved: true,
      undo: () => updateCalendarStatus(event.id, previous),
    });
    window.requestAnimationFrame(() => (document.getElementById(`edit-${event.id}`) ?? document.getElementById("add-calendar-event"))?.focus());
  }

  return (
    <div className="page m-cal">
      <header className="ph">
        <span className="mchip mchip-lg"><CalendarMark className="g" /></span>
        <div className="ph-t"><h1>日程</h1></div>
        <div className="ph-act">
          <button id="add-calendar-event" className="btn btn-primary" type="button" disabled={!hydrated} onClick={() => setIsFormOpen(true)}>
            <CalendarPlus className="i" aria-hidden="true" />新增事件
          </button>
        </div>
      </header>

      {actionError ? <p className="field-error" role="alert">{actionError}</p> : null}

      {!hydrated ? (
        <section className="w" role="status" aria-live="polite">
          <span className="sk" style={{ height: "1.25rem", width: "30%" }} />
          <span className="sk" style={{ height: "10rem" }} />
          <span className="vh">正在读取本地日程</span>
        </section>
      ) : (
        <>
          <div className="grid">
            <div className="kpi m-cal s3 kpi-rich">
              <span className="k"><CalendarMark className="g" />今天</span>
              <span className="v"><Roll value={todayOpen.length} /><small>项待办日程</small></span>
              {doneToday.length > 0 ? <span className="s">已完成 {doneToday.length} 项 · {doneToday.map((event) => event.title).join("、")}</span> : null}
              {todayTotal > 0 ? (
                <div className="kpi-prog" role="img" aria-label={`今日已完成 ${doneToday.length} / ${todayTotal} 项日程`}>
                  <i style={{ width: `${todayDonePct}%` }} />
                </div>
              ) : null}
              {todayOpen.length > 0 ? (
                <ul className="kpi-list">
                  {todayOpen.slice(0, 2).map((event) => (
                    <li key={event.id}>
                      <b>{event.title}</b>
                      <time dateTime={event.startsAt}>{event.allDay ? "全天" : formatClock(event.startsAt)}</time>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
            <div className="kpi m-inbox s3 kpi-rich">
              <span className="k"><CalendarDays className="i" aria-hidden="true" />未来 7 天</span>
              <span className="v"><Roll value={weekOpen.length} /></span>
              <span className="s">{`${formatShortDate(today)} – ${formatShortDate(weekEnd)}`}</span>
              <div className="kpi-bars" role="img" aria-label="未来 7 天每天待办日程数">
                {nextSevenDays.map((day, i) => {
                  const dayCount = nextSevenCounts[i] ?? 0;
                  const barHeight = dayCount > 0 ? Math.max(18, Math.round((dayCount / maxNextSevenCount) * 100)) : 0;
                  const colClass = [
                    "kpi-bar-col",
                    i === 0 ? "is-today" : "",
                    dayCount === 0 ? "is-empty" : "",
                  ].filter(Boolean).join(" ");
                  return (
                    <div key={day} className={colClass} title={`${formatShortDate(day)}：${dayCount} 项`}>
                      <div className="kpi-bar-track">
                        <i className="kpi-bar-fill" style={{ height: `${barHeight}%` }} />
                      </div>
                      <small>{i === 0 ? "今" : weekdayShort[weekday(day)]!.slice(1)}</small>
                    </div>
                  );
                })}
              </div>
            </div>
            <div className="kpi m-case s3 kpi-rich">
              <span className="k"><Flag className="i" aria-hidden="true" />待处理截止</span>
              <span className="v"><Roll value={deadlines.length} /></span>
              {nextDeadlineSub ? <span className="s">{nextDeadlineSub}</span> : null}
              {deadlines.length > 0 ? (
                <ul className="kpi-list">
                  {deadlines.slice(0, 3).map((event) => (
                    <li key={event.id}>
                      <b>{event.title}</b>
                      <time dateTime={event.startsAt}>{relativeDay(getEventDate(event), today)}</time>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
            <MiniCalendar
              month={shownMonth}
              today={today}
              events={sortedEvents}
              selectedDate={selectedDate}
              onMonth={(direction) => {
                const d = new Date(`${shownMonth}-01T12:00:00Z`);
                d.setUTCMonth(d.getUTCMonth() + direction);
                setMonth(d.toISOString().slice(0, 7));
              }}
              onPick={pickDate}
            />
          </div>

          <section className="w" aria-labelledby="wk-name">
            <header className="w-h">
              <span className="mchip"><CalendarDays className="i" aria-hidden="true" /></span>
              <h2 id="wk-h"><span id="wk-name">{formatShortDate(weekStart)} 起的安排</span><small>7 天</small></h2>
              <span className="sp" />
              <div className="legend">
                {typesInWeek.map((type) => (
                  <span key={type}><i style={{ background: `var(--${type === "deadline" ? "amber" : eventTypeColors[type as CalendarEventType]}-500)` }} />{type === "deadline" ? "截止" : calendarEventTypeLabels[type as CalendarEventType]}</span>
                ))}
              </div>
              <div className="wkv-nav" role="group" aria-label="切换周视图">
                <button className="ibtn boxed" type="button" aria-label="上一周" onClick={() => setWeekOffset((w) => w - 1)}>
                  <ChevronLeft className="i" aria-hidden="true" />
                </button>
                {weekOffset !== 0 ? (
                  <button className="btn btn-sm btn-line" type="button" onClick={() => setWeekOffset(0)}>回到本周</button>
                ) : null}
                <button className="ibtn boxed" type="button" aria-label="下一周" onClick={() => setWeekOffset((w) => w + 1)}>
                  <ChevronRight className="i" aria-hidden="true" />
                </button>
              </div>
            </header>
            <div className="wkv-scroll"><div className="wkv-inner">
              <div className="wkv">
                <span aria-hidden="true" />
                {weekDays.map((day) => {
                  const isToday = day === today;
                  return (
                    <button
                      key={day}
                      type="button"
                      className={`wkv-h${isToday ? " today" : ""}`}
                      aria-pressed={selectedDate === day}
                      aria-label={`周视图筛选 ${formatShortDate(day)}（${weekdayShort[weekday(day)]}）`}
                      onClick={() => pickDate(day)}
                    >
                      {isToday ? "今天" : weekdayShort[weekday(day)]}
                      <b>{Number(day.slice(8, 10))}</b>
                    </button>
                  );
                })}
              </div>
              <div className="wkv-body" style={{ height: `${(to - from) * hourRem}rem` }}>
                <div className="wkv-lines">
                  {Array.from({ length: to - from + 1 }, (_, i) => <div key={i} className="wkv-line" style={{ top: `${i * hourRem}rem` }} />)}
                </div>
                <div className="wkv wkv-cols">
                  <div className="wkv-axis">
                    {Array.from({ length: Math.floor((to - from) / 2) + 1 }, (_, i) => from + i * 2).map((h) => (
                      <span key={h} style={{ top: `${(h - from) * hourRem}rem` }}>{`${String(h).padStart(2, "0")}:00`}</span>
                    ))}
                  </div>
                  {weekDays.map((day, i) => {
                    const isToday = day === today;
                    return (
                      <div key={day} className={`wkv-day${isToday ? " today" : ""}`}>
                        {dayBlocks[i]!.map((block) => {
                          const event = block.event;
                          const color = eventColor(event);
                          const style = {
                            top: `${(block.start - from) * hourRem}rem`,
                            height: `${Math.max(2.25, (block.end - block.start) * hourRem - 0.25)}rem`,
                            left: `calc(${(block.lane / block.lanes) * 100}% + 0.25rem)`,
                            right: `calc(${((block.lanes - block.lane - 1) / block.lanes) * 100}% + 0.25rem)`,
                            width: `calc(${(1 / block.lanes) * 100}% - 0.5rem)`,
                          } as CSSProperties;
                          return (
                            <button
                              key={event.id}
                              type="button"
                              className={`wkv-ev ${event.isDeadline ? "dl" : `x-${color}`}${event.status === "done" ? " done" : ""}`}
                              style={style}
                              title={event.title}
                              aria-label={`周视图编辑：${event.title}（${formatClock(event.startsAt)}）`}
                              disabled={!hydrated}
                              onClick={() => {
                                setEditingEvent(event);
                                setIsFormOpen(true);
                              }}
                            >
                              <b>{event.title}</b>
                              <small>{`${formatClock(event.startsAt)}${event.endsAt ? `–${formatClock(event.endsAt)}` : ""}${event.isDeadline ? " · 截止" : ""}${event.status === "done" ? " · 已完成" : event.recurrence ? ` · ${event.recurrence}` : ""}`}</small>
                            </button>
                          );
                        })}
                        {isToday && nowHours !== null && nowHours >= from && nowHours <= to ? (
                          <div className="wkv-now" style={{ top: `${(nowHours - from) * hourRem}rem` }} title={`现在 ${clock(nowHours)}`} />
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div></div>
            {weekEvents.some((e) => e.allDay && e.status === "scheduled") ? (
              <p className="sub wkv-allday">全天：{weekEvents.filter((e) => e.allDay && e.status === "scheduled").map((e) => `${formatShortDate(getEventDate(e))} ${e.title}`).join(" · ")}</p>
            ) : null}
          </section>

          <section className="w" aria-labelledby="agenda-name">
            <header className="w-h">
              <span className="mchip"><CalendarMark className="g" /></span>
              <h2 id="agenda-title"><span id="agenda-name">日程清单</span></h2>
              <span className="sp" />
              <Capsule
                label="日程范围"
                value={filter}
                options={agendaFilters.map((f) => ({ value: f.value, label: f.label, sub: `${count(f.value)} 项` }))}
                face={{ title: agendaFilters.find((f) => f.value === filter)!.label, sub: `${selectedDate ? `${formatShortDate(selectedDate)} · ` : ""}${count(filter)} 项` }}
                onChange={(value) => { setFilter(value); setSelectedDate(null); }}
                extras={[{
                  key: "date",
                  kind: "date",
                  aria: "查看日期",
                  text: selectedDate ? `日期 ${formatShortDate(selectedDate)}` : "所有日期",
                  value: selectedDate ?? "",
                  onChange: (date) => {
                    if (date && !isIsoDate(date)) return;
                    setSelectedDate(date || null);
                    if (date) setFilter("all");
                  },
                }]}
              />
            </header>
            {selectedDate ? (
              <p className="agenda-date-note">
                只看 {longDay(selectedDate)}
                <button className="btn btn-sm btn-line" type="button" onClick={() => setSelectedDate(null)}>显示所有日期</button>
              </p>
            ) : null}
            {grouped.length === 0 ? (
              <p className="rec-empty"><span className="empty-dot" aria-hidden="true" />{selectedDate ? "这一天没有安排" : "这个范围没有日程"}</p>
            ) : grouped.map(([date, events]) => (
              <section className="agenda-day" key={date} aria-labelledby={`agenda-${date}`}>
                <div className="dh"><h3 id={`agenda-${date}`}>{relativeDay(date, today)}</h3><span>{longDay(date)} · <Roll value={events.length} /> 项</span></div>
                <ol className="ev-list">
                  {events.map((event) => (
                    <EventRow
                      key={event.id}
                      event={event}
                      onEdit={() => { setEditingEvent(event); setIsFormOpen(true); }}
                      onDelete={() => setDeleteTarget(event)}
                      onStatus={(status) => changeStatus(event, status)}
                    />
                  ))}
                </ol>
              </section>
            ))}
          </section>
        </>
      )}

      {isFormOpen ? <CalendarEntryDialog
        event={editingEvent}
        initialDate={selectedDate ?? today}
        onClose={closeForm}
        onSave={(input) => {
          if (!hydrated) return false;
          if (editingEvent) {
            if (!updateCalendarEvent(editingEvent.id, input)) return false;
          } else {
            addCalendarEvent(input);
          }
          notify({ message: `已${editingEvent ? "更新" : "新增"}日程：${input.title}`, claimsSaved: true });
          setActionError("");
          setFilter("all");
          setSelectedDate(input.date);
          closeForm();
          return true;
        }}
      /> : null}
      {deleteTarget ? <DeleteCalendarDialog event={deleteTarget} onClose={closeDelete} onConfirm={() => {
        if (!hydrated) return false;
        const removed = removeCalendarEvent(deleteTarget.id);
        if (!removed) return false;
        setActionError("");
        closeDelete();
        notify({
          message: `已删除：${removed.title}`,
          claimsSaved: true,
          focusUndo: true,
          undo: () => {
            if (!restoreCalendarEvent(removed)) {
              setActionError("未能恢复这项日程，请重试。");
              return;
            }
            setFilter("all");
            setSelectedDate(getEventDate(removed));
            notify({ message: `已恢复日程：${removed.title}`, claimsSaved: true });
            window.requestAnimationFrame(() => document.getElementById(`edit-${removed.id}`)?.focus());
          },
        });
        return true;
      }} /> : null}
    </div>
  );
}

function EventRow({ event, onEdit, onDelete, onStatus }: { event: CalendarEvent; onEdit: () => void; onDelete: () => void; onStatus: (status: CalendarEventStatus) => void }) {
  const color = eventColor(event);
  const statusTone = event.status === "done" ? "ok" : event.status === "cancelled" ? "" : "info";
  return (
    <li className={`ev-card x-${color}${event.status === "done" ? " is-done" : event.status === "cancelled" ? " is-cancel" : ""}`} data-status={event.status}>
      <time dateTime={event.startsAt}>{event.allDay ? "全天" : formatClock(event.startsAt)}</time>
      <span className="ev-ic"><EventTypeIcon type={event.type} /></span>
      <div>
        <div className="ev-t">
          <h4 className="ev-tt">{event.title}</h4>
          {event.isDeadline && event.status === "scheduled" ? <span className="pill warn"><Flag className="i" aria-hidden="true" />截止</span> : null}
        </div>
        {event.location || event.recurrence ? (
          <div className="ev-m">
            {event.location ? <span className="pill"><MapPin className="i" aria-hidden="true" />{event.location}</span> : null}
            {event.recurrence ? <span className="pill"><RefreshCcw className="i" aria-hidden="true" />{event.recurrence}</span> : null}
          </div>
        ) : null}
        {event.note ? <p className="ev-n">{event.note}</p> : null}
        <div className="ev-a" role="group" aria-label={`管理日程：${event.title}`}>
          <button id={`edit-${event.id}`} className="btn btn-sm btn-ghost" type="button" onClick={onEdit} aria-label={`编辑：${event.title}`}>编辑</button>
          {event.status === "scheduled" ? (
            <>
              <button className="btn btn-sm btn-ghost" type="button" onClick={() => onStatus("done")} aria-label={`完成：${event.title}`}><Check className="i" aria-hidden="true" />完成</button>
              <button className="btn btn-sm btn-ghost" type="button" onClick={() => onStatus("cancelled")} aria-label={`取消日程：${event.title}`}>取消日程</button>
            </>
          ) : (
            <button className="btn btn-sm btn-ghost" type="button" onClick={() => onStatus("scheduled")} aria-label={`重新安排：${event.title}`}><RotateCcw className="i" aria-hidden="true" />重新安排</button>
          )}
          <button className="btn btn-sm btn-danger" type="button" onClick={onDelete} aria-label={`删除：${event.title}`}>删除</button>
        </div>
      </div>
      <div className="ev-r">
        <span className={`pill${statusTone ? ` ${statusTone}` : ""}`}>{event.status === "done" ? <Check className="i" aria-hidden="true" /> : null}{calendarEventStatusLabels[event.status]}</span>
        <span className="sub">{calendarEventTypeLabels[event.type]}</span>
      </div>
    </li>
  );
}

function CalendarEntryDialog({ event: calendarEvent, initialDate, onClose, onSave }: {
  event: CalendarEvent | null;
  initialDate: string;
  onClose: () => void;
  onSave: (input: AddCalendarEventInput) => boolean;
}) {
  const dialogRef = useRef<HTMLElement>(null);
  const [title, setTitle] = useState(calendarEvent?.title ?? "");
  const [type, setType] = useState<CalendarEventType>(calendarEvent?.type ?? "schedule");
  const [date, setDate] = useState(calendarEvent ? getEventDate(calendarEvent) : initialDate);
  const [time, setTime] = useState(calendarEvent && !calendarEvent.allDay ? formatClock(calendarEvent.startsAt) : "");
  const [location, setLocation] = useState(calendarEvent?.location ?? "");
  const [errors, setErrors] = useState<{ title?: string; date?: string }>({});
  const [saveError, setSaveError] = useState("");

  const close = useCallback(() => {
    setErrors({});
    onClose();
  }, [onClose]);

  useDialog(true, dialogRef, close);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const nextErrors = { title: title.trim() ? undefined : "请填写事件名称。", date: date ? undefined : "请选择日期。" };
    setErrors(nextErrors);
    if (Object.values(nextErrors).some(Boolean)) return;
    try {
      if (!onSave({ title: title.trim(), type, date, time, location })) setSaveError("未能保存，请检查日期和时间后重试。");
    } catch {
      setSaveError("未能保存，请检查日期和时间后重试。");
    }
  };

  return (
    <DialogPortal>
    <div className="dialog-backdrop" role="presentation" onMouseDown={close}>
      <section ref={dialogRef} className="dialog m-cal" role="dialog" aria-modal="true" aria-labelledby="calendar-entry-title" onMouseDown={(event) => event.stopPropagation()}>
        <div className="dialog-header">
          <span className="mchip"><CalendarMark className="g" /></span>
          <div><h2 id="calendar-entry-title">{calendarEvent ? "编辑日程事件" : "新增日程事件"}</h2></div>
          <button className="ibtn" type="button" aria-label={calendarEvent ? "关闭编辑事件" : "关闭新增事件"} onClick={close}><X className="i" aria-hidden="true" /></button>
        </div>
        <form className="dialog-body" onSubmit={submit} noValidate>
          {saveError ? <p className="field-error" role="alert">{saveError}</p> : null}
          <div className="field">
            <label htmlFor="calendar-title">事件名称<span className="req" aria-hidden="true">*</span></label>
            <input
              data-autofocus
              className="input"
              id="calendar-title"
              type="text"
              required
              value={title}
              placeholder="例如：复核主分析数据集"
              aria-invalid={Boolean(errors.title)}
              aria-describedby={errors.title ? "calendar-title-error" : undefined}
              onChange={(event) => {
                setTitle(event.target.value);
                if (errors.title) setErrors((current) => ({ ...current, title: undefined }));
              }}
            />
            {errors.title ? <p className="field-error" id="calendar-title-error" role="alert">{errors.title}</p> : null}
          </div>
          <div className="field">
            <label htmlFor="calendar-type">事件类型</label>
            <select className="select" id="calendar-type" value={type} onChange={(event) => setType(event.target.value as CalendarEventType)}>
              {calendarEventTypes.map((value) => <option value={value} key={value}>{calendarEventTypeLabels[value]}</option>)}
            </select>
          </div>
          <div className="f2">
            <div className="field">
              <label htmlFor="calendar-date">日期<span className="req" aria-hidden="true">*</span></label>
              <input
                className="input"
                id="calendar-date"
                type="date"
                required
                value={date}
                aria-invalid={Boolean(errors.date)}
                aria-describedby={errors.date ? "calendar-date-error" : undefined}
                onChange={(event) => {
                  setDate(event.target.value);
                  if (errors.date) setErrors((current) => ({ ...current, date: undefined }));
                }}
              />
              {errors.date ? <p className="field-error" id="calendar-date-error" role="alert">{errors.date}</p> : null}
            </div>
            <div className="field">
              <div className="field-label-row">
                <label className="field-label" htmlFor="calendar-time">时间</label>
                <span className="sub" id="calendar-time-hint">留空为全天</span>
              </div>
              <input className="input" id="calendar-time" type="time" aria-describedby="calendar-time-hint" value={time} onChange={(event) => setTime(event.target.value)} />
            </div>
          </div>
          <div className="field">
            <label htmlFor="calendar-location">地点</label>
            <input className="input" id="calendar-location" type="text" value={location} placeholder="可选" onChange={(event) => setLocation(event.target.value)} />
          </div>
          <div className="form-actions">
            <button className="btn btn-sm btn-ghost" type="button" onClick={close}>取消</button>
            <button className="btn btn-sm btn-primary" type="submit">{calendarEvent ? <Check className="i" aria-hidden="true" /> : <CalendarPlus className="i" aria-hidden="true" />}{calendarEvent ? "保存更改" : "保存事件"}</button>
          </div>
        </form>
      </section>
    </div>
    </DialogPortal>
  );
}

function DeleteCalendarDialog({ event, onClose, onConfirm }: { event: CalendarEvent; onClose: () => void; onConfirm: () => boolean }) {
  const dialogRef = useRef<HTMLElement>(null);
  const [error, setError] = useState("");
  useDialog(true, dialogRef, onClose);
  return (
    <DialogPortal>
    <div className="dialog-backdrop" role="presentation" onMouseDown={onClose}>
      <section ref={dialogRef} className="dialog m-cal" role="dialog" aria-modal="true" aria-labelledby="calendar-delete-title" aria-describedby="calendar-delete-description" onMouseDown={(mouseEvent) => mouseEvent.stopPropagation()}>
        <div className="dialog-header">
          <div><h2 id="calendar-delete-title">删除日程事件</h2></div>
          <button className="ibtn" type="button" aria-label="关闭删除确认" onClick={onClose}><X className="i" aria-hidden="true" /></button>
        </div>
        <div className="dialog-body">
          <p className="dialog-description" id="calendar-delete-description">删除“{event.title}”？删除后可以撤销。</p>
          {error ? <p className="field-error" role="alert">{error}</p> : null}
          <div className="form-actions">
            <button data-autofocus className="btn btn-sm btn-ghost" type="button" onClick={onClose}>保留事件</button>
            <button className="btn btn-sm btn-danger-solid" type="button" onClick={() => { if (!onConfirm()) setError("未能删除这项日程，请重试。"); }}>
              <Trash2 className="i" aria-hidden="true" />确认删除
            </button>
          </div>
        </div>
      </section>
    </div>
    </DialogPortal>
  );
}
