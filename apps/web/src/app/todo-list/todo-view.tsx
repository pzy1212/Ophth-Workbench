"use client";

import type { Reminder } from "@ophth-workbench/shared";
import { Clock3, ListChecks, Plus } from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";

import { TodoMark } from "@/components/navigation-icons";
import { ReminderItem } from "@/components/reminder-item";
import { Roll } from "@/components/spectrum/roll";
import { useActionToast } from "@/components/spectrum/toasts";
import { Rings } from "@/components/spectrum/viz";
import { formatClock, formatShortDate, getLocalIsoDate } from "@/lib/format";
import { shanghaiHours, useNowMinute } from "@/lib/use-now-minute";
import { useWorkbenchDate } from "@/lib/use-workbench-date";
import { useWorkbench } from "@/lib/workbench-store";

export function sortIncompleteReminders(left: Reminder, right: Reminder) {
  if (left.dueAt && right.dueAt) {
    const dueOrder = Date.parse(left.dueAt) - Date.parse(right.dueAt);
    if (dueOrder) return dueOrder;
  } else if (left.dueAt) {
    return -1;
  } else if (right.dueAt) {
    return 1;
  }
  return Date.parse(right.createdAt) - Date.parse(left.createdAt);
}

function sortCompletedReminders(left: Reminder, right: Reminder) {
  return Date.parse(right.completedAt ?? right.createdAt) - Date.parse(left.completedAt ?? left.createdAt);
}

const LINE_FROM = 7;
const LINE_TO = 22;
const DUE_LINE_MIN_CLEARANCE = 15;

export type DueLineEdge = "start" | "end";
export type DueLineTier = "normal" | "low";

export type DueLinePoint<T extends Reminder = Reminder> = {
  readonly reminder: T;
  readonly pos: number;
  readonly edge?: DueLineEdge;
  readonly tier: DueLineTier;
};

function linePosition(hours: number) {
  return Math.min(100, Math.max(0, ((hours - LINE_FROM) / (LINE_TO - LINE_FROM)) * 100));
}

export function layoutDueLinePoints<T extends Reminder>(points: readonly T[]): {
  items: DueLinePoint<T>[];
  hasStagger: boolean;
} {
  const ordered = points.slice().sort((a, b) => Date.parse(a.dueAt!) - Date.parse(b.dueAt!));
  let lastNormal = -Infinity;
  let lastLow = -Infinity;
  let hasStagger = false;

  const items: DueLinePoint<T>[] = ordered.map((reminder) => {
    const pos = linePosition(shanghaiHours(reminder.dueAt!));
    const edge: DueLineEdge | undefined = pos <= 10 ? "start" : pos >= 90 ? "end" : undefined;
    let tier: DueLineTier;
    if (pos - lastNormal >= DUE_LINE_MIN_CLEARANCE) {
      tier = "normal";
      lastNormal = pos;
    } else if (pos - lastLow >= DUE_LINE_MIN_CLEARANCE) {
      tier = "low";
      lastLow = pos;
    } else if (pos - lastNormal >= pos - lastLow) {
      tier = "normal";
      lastNormal = pos;
    } else {
      tier = "low";
      lastLow = pos;
    }
    if (tier === "low") hasStagger = true;
    return { reminder, pos, edge, tier };
  });

  return { items, hasStagger };
}

export function TodoView() {
  const { addReminder, hydrated, reminders, removeReminder, restoreReminder, toggleReminder, persistenceStatus } = useWorkbench();
  const today = useWorkbenchDate() ?? getLocalIsoDate();
  const nowMinute = useNowMinute();
  const [title, setTitle] = useState("");
  const [dueAt, setDueAt] = useState("");
  const [location, setLocation] = useState("");
  const [errors, setErrors] = useState<{ title?: string; dueAt?: string }>({});
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const notify = useActionToast(persistenceStatus);

  const incomplete = useMemo(() => reminders.filter((r) => r.completedAt === null).slice().sort(sortIncompleteReminders), [reminders]);
  const completed = useMemo(() => reminders.filter((r) => r.completedAt !== null).slice().sort(sortCompletedReminders), [reminders]);
  const dueToday = incomplete.filter((r) => r.dueAt && getLocalIsoDate(new Date(r.dueAt)) === today).length;
  const lastDone = completed[0]?.completedAt ?? null;
  const todayPoints = reminders
    .filter((r) => r.dueAt && getLocalIsoDate(new Date(r.dueAt)) === today)
    .slice()
    .sort((a, b) => Date.parse(a.dueAt!) - Date.parse(b.dueAt!));
  const dueLine = layoutDueLinePoints(todayPoints);
  const nowHours = nowMinute === null ? null : shanghaiHours(nowMinute * 60_000);
  const soon = (r: Reminder) => !!r.dueAt && nowMinute !== null && Date.parse(r.dueAt) - nowMinute * 60_000 <= 4 * 3_600_000;

  function submitReminder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!hydrated) return;
    const nextErrors = {
      title: title.trim() ? undefined : "请填写事项名称。",
      dueAt: dueAt && Number.isNaN(new Date(dueAt).getTime()) ? "请选择有效的日期与时间。" : undefined,
    };
    setErrors(nextErrors);
    if (Object.values(nextErrors).some(Boolean)) return;
    const reminder = addReminder({ title, dueAt, location });
    if (!reminder) {
      setErrors({ dueAt: "无法保存该时间，请重新选择。" });
      return;
    }
    setTitle("");
    setDueAt("");
    setLocation("");
    setErrors({});
    notify({ message: `已添加“${reminder.title}”`, claimsSaved: true });
  }

  function changeCompletion(reminder: Reminder) {
    toggleReminder(reminder.id);
    setConfirmingId(null);
    notify(reminder.completedAt
      ? { message: `已将“${reminder.title}”重新打开`, claimsSaved: true }
      : { message: `已完成“${reminder.title}”`, claimsSaved: true, undo: () => toggleReminder(reminder.id) });
    window.requestAnimationFrame(() => document.getElementById(`toggle-${reminder.id}`)?.focus());
  }

  function confirmDelete(reminder: Reminder) {
    const removed = removeReminder(reminder.id);
    setConfirmingId(null);
    if (!removed) {
      notify({ message: "该事项已不存在", tone: "warn" });
      return;
    }
    notify({
      message: `已删除“${removed.title}”`,
      claimsSaved: true,
      focusUndo: true,
      undo: () => {
        const restored = restoreReminder(removed);
        notify(restored ? { message: `已恢复“${removed.title}”`, claimsSaved: true } : { message: `“${removed.title}”已经存在`, tone: "warn" });
        if (restored) window.requestAnimationFrame(() => document.getElementById(`toggle-${removed.id}`)?.focus());
      },
    });
  }

  return (
    <div className="page m-todo">
      <header className="ph">
        <span className="mchip mchip-lg"><TodoMark className="g" /></span>
        <div className="ph-t"><h1>Todo List</h1></div>
      </header>

      {!hydrated ? (
        <section className="w" role="status" aria-live="polite">
          <span className="sk" style={{ height: "1.25rem", width: "30%" }} />
          <span className="sk" style={{ height: "6rem" }} />
          <span className="vh">正在读取本地 Todo List</span>
        </section>
      ) : (
        <div className="grid">
          <section className="w s4" aria-labelledby="td-ring">
            <header className="w-h"><span className="mchip"><ListChecks className="i" aria-hidden="true" /></span><h2 id="td-ring">完成情况</h2></header>
            <div className="prog-w" style={{ flex: 1 }}>
              <Rings size={128} stroke={14} gap={0} rings={[{ value: completed.length, max: Math.max(1, reminders.length), color: "leaf" }]}>
                <span className="ring-c"><b><Roll value={incomplete.length} /></b><small>项待完成</small></span>
              </Rings>
              <ul className="prog-legend">
                <li>
                  <i style={{ background: "var(--leaf-100)", boxShadow: "inset 0 0 0 2px var(--leaf-500)" }} />
                  <span>待完成</span>
                  <b><Roll value={incomplete.length} /><small>今天到期 {dueToday}</small></b>
                </li>
                <li>
                  <i style={{ background: "var(--leaf-500)" }} />
                  <span>已完成</span>
                  <b><Roll value={completed.length} /><small>{lastDone ? (getLocalIsoDate(new Date(lastDone)) === today ? `今天 ${formatClock(lastDone)}` : formatShortDate(lastDone)) : "—"}</small></b>
                </li>
              </ul>
            </div>
          </section>

          <section className="w s8" aria-labelledby="td-line">
            <header className="w-h">
              <span className="mchip"><Clock3 className="i" aria-hidden="true" /></span>
              <h2 id="td-line">今天的时间线</h2>
              <span className="sp" />
              <div className="legend">
                <span><i style={{ background: "var(--surface)", boxShadow: "inset 0 0 0 2px var(--leaf-500)", borderRadius: "50%" }} />待完成</span>
                <span><i style={{ background: "var(--leaf-500)", borderRadius: "50%" }} />已完成</span>
              </div>
            </header>
            <div className={`due-line${dueLine.hasStagger ? " has-stagger" : ""}`} role="img" aria-label={`今天各事项的到期时间${nowHours !== null ? `，当前 ${String(Math.floor(nowHours)).padStart(2, "0")}:${String(Math.round((nowHours % 1) * 60)).padStart(2, "0")}` : ""}`}>
              {nowHours !== null && nowHours >= LINE_FROM && nowHours <= LINE_TO ? <span className="now" style={{ left: `${linePosition(nowHours)}%` }} /> : null}
              {dueLine.items.map(({ reminder: r, pos, edge, tier }) => (
                <span
                  key={r.id}
                  className={`due-pt${r.completedAt ? " done" : soon(r) ? " soon" : ""}`}
                  data-edge={edge}
                  data-tier={tier === "low" ? "low" : undefined}
                  title={`${formatClock(r.dueAt!)} ${r.title}`}
                  style={{ left: `${pos}%` }}
                >
                  <i /><span>{formatClock(r.dueAt!)}</span><small>{r.title.length > 9 ? `${r.title.slice(0, 9)}…` : r.title}</small>
                </span>
              ))}
            </div>
            <div className="due-axis" aria-hidden="true">
              {[7, 10, 13, 16, 19, 22].map((h) => <span key={h}>{`${String(h).padStart(2, "0")}:00`}</span>)}
            </div>
          </section>

          <div className="s8 td-groups">
            <section className="w" aria-labelledby="incomplete-reminders-name">
              <header className="w-h"><h2 id="incomplete-reminders-title"><span id="incomplete-reminders-name">未完成</span><small aria-label={`${incomplete.length} 项`}>{incomplete.length}</small></h2></header>
              {incomplete.length ? (
                <ul className="td-list">
                  {incomplete.map((reminder) => (
                    <ReminderItem
                      key={reminder.id}
                      reminder={reminder}
                      confirmingDelete={confirmingId === reminder.id}
                      onToggle={() => changeCompletion(reminder)}
                      onRequestDelete={() => setConfirmingId(reminder.id)}
                      onCancelDelete={() => setConfirmingId(null)}
                      onConfirmDelete={() => confirmDelete(reminder)}
                    />
                  ))}
                </ul>
              ) : <p className="rec-empty"><span className="empty-dot" aria-hidden="true" />暂无未完成事项</p>}
            </section>
            <section className="w" aria-labelledby="completed-reminders-name">
              <header className="w-h"><h2 id="completed-reminders-title"><span id="completed-reminders-name">已完成</span><small aria-label={`${completed.length} 项`}>{completed.length}</small></h2></header>
              {completed.length ? (
                <ul className="td-list">
                  {completed.map((reminder) => (
                    <ReminderItem
                      key={reminder.id}
                      reminder={reminder}
                      confirmingDelete={confirmingId === reminder.id}
                      onToggle={() => changeCompletion(reminder)}
                      onRequestDelete={() => setConfirmingId(reminder.id)}
                      onCancelDelete={() => setConfirmingId(null)}
                      onConfirmDelete={() => confirmDelete(reminder)}
                    />
                  ))}
                </ul>
              ) : <p className="rec-empty"><span className="empty-dot" aria-hidden="true" />还没有已完成事项</p>}
            </section>
          </div>

          <form className="w s4 td-form" aria-labelledby="new-reminder-heading" onSubmit={submitReminder} noValidate>
            <header className="w-h"><span className="mchip mchip-solid"><Plus className="i" aria-hidden="true" /></span><h2 id="new-reminder-heading">新增事项</h2></header>
            <div className="field">
              <label htmlFor="todo-title">事项<span className="req" aria-hidden="true">*</span></label>
              <input
                className="input"
                id="todo-title"
                type="text"
                required
                maxLength={160}
                value={title}
                placeholder="例如：复核 OCTA 排除原因"
                aria-invalid={Boolean(errors.title)}
                aria-describedby={errors.title ? "todo-title-error" : undefined}
                onChange={(event) => {
                  setTitle(event.target.value);
                  if (errors.title) setErrors((current) => ({ ...current, title: undefined }));
                }}
              />
              {errors.title ? <p className="field-error" id="todo-title-error" role="alert">{errors.title}</p> : null}
            </div>
            <div className="field">
              <label htmlFor="todo-due-at">日期与时间</label>
              <input
                className="input"
                id="todo-due-at"
                type="datetime-local"
                value={dueAt}
                aria-invalid={Boolean(errors.dueAt)}
                aria-describedby={errors.dueAt ? "todo-due-at-error" : undefined}
                onChange={(event) => {
                  setDueAt(event.target.value);
                  if (errors.dueAt) setErrors((current) => ({ ...current, dueAt: undefined }));
                }}
              />
              {errors.dueAt ? <p className="field-error" id="todo-due-at-error" role="alert">{errors.dueAt}</p> : null}
            </div>
            <div className="field">
              <label htmlFor="todo-location">地点</label>
              <input className="input" id="todo-location" type="text" maxLength={120} value={location} placeholder="可选" onChange={(event) => setLocation(event.target.value)} />
            </div>
            <button className="btn btn-primary" type="submit"><Plus className="i" aria-hidden="true" />添加事项</button>
          </form>
        </div>
      )}
    </div>
  );
}
