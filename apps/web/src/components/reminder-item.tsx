"use client";

import type { Reminder } from "@ophth-workbench/shared";
import { Check, Clock3, MapPin, Pencil, Trash2, X } from "lucide-react";
import { useCallback, useRef, useState, type FormEvent, type KeyboardEvent } from "react";

import { DialogPortal } from "@/components/dialog-portal";
import { TodoMark } from "@/components/navigation-icons";
import { useActionToast } from "@/components/spectrum/toasts";
import { formatClock, formatShortDate, getLocalIsoDate } from "@/lib/format";
import { useDialog } from "@/lib/use-dialog";
import { useWorkbench } from "@/lib/workbench-store";
import { useNowMinute } from "@/lib/use-now-minute";
import { useWorkbenchDate } from "@/lib/use-workbench-date";


export type ReminderItemProps = {
  reminder: Reminder;
  density?: "compact" | "comfortable";
  showMetadata?: boolean;
  confirmingDelete: boolean;
  onToggle: () => void;
  onRequestDelete: () => void;
  onCancelDelete: () => void;
  onConfirmDelete: () => void;
};

function formatReminderDateTime(value: string, today: string) {
  const date = getLocalIsoDate(new Date(value));
  const dateLabel = date === today ? "今天" : formatShortDate(date);
  return `${dateLabel} ${formatClock(value)}`;
}

/** 4 小时内到期（含已过期）用琥珀色提醒，其余用模块色。 */
function dueTone(dueAt: string, nowMinute: number | null) {
  if (nowMinute === null) return "mod";
  return Date.parse(dueAt) - nowMinute * 60_000 <= 4 * 3_600_000 ? "warn" : "mod";
}

export function ReminderItem({
  confirmingDelete,
  density = "comfortable",
  onCancelDelete,
  onConfirmDelete,
  onRequestDelete,
  onToggle,
  reminder,
  showMetadata = density === "comfortable",
}: ReminderItemProps) {
  const { hydrated, persistenceStatus } = useWorkbench();
  const today = useWorkbenchDate() ?? getLocalIsoDate();
  const [editing, setEditing] = useState(false);
  const notify = useActionToast(persistenceStatus);
  const closeEditor = useCallback(() => setEditing(false), []);
  const completed = reminder.completedAt !== null;
  const deleteButtonId = `delete-${reminder.id}`;
  const nowMinute = useNowMinute();

  function cancelDelete() {
    onCancelDelete();
    window.requestAnimationFrame(() => document.getElementById(deleteButtonId)?.focus());
  }

  function handleConfirmationKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    cancelDelete();
  }

  const compact = density === "compact";
  return (
    <li className={compact ? "todo-li" : `todo-card${completed ? " done" : ""}`} data-completed={completed ? "true" : "false"}>
      <input
        className="chk"
        id={`toggle-${reminder.id}`}
        type="checkbox"
        checked={completed}
        disabled={!hydrated}
        onChange={onToggle}
        aria-label={`${completed ? "重新打开" : "完成"}：${reminder.title}`}
      />

      <div className="todo-b">
        <span className="todo-t">{reminder.title}</span>
        {showMetadata ? (
          <div className="todo-m">
            {reminder.dueAt ? (
              <span className={`pill${completed ? "" : " mod"}`}>
                <Clock3 className="i" aria-hidden="true" />
                <span className="vh">时间</span>
                <time dateTime={reminder.dueAt}>{formatReminderDateTime(reminder.dueAt, today)}</time>
              </span>
            ) : null}
            {reminder.location ? (
              <span className="pill">
                <MapPin className="i" aria-hidden="true" />
                <span className="vh">地点</span>
                <span>{reminder.location}</span>
              </span>
            ) : null}
            <span className="sub">
              <span>创建</span> <time dateTime={reminder.createdAt}>{formatReminderDateTime(reminder.createdAt, today)}</time>
            </span>
            {reminder.completedAt ? (
              <span className="pill ok">
                <Check className="i" aria-hidden="true" />
                <span>完成</span> <time dateTime={reminder.completedAt}>{formatReminderDateTime(reminder.completedAt, today)}</time>
              </span>
            ) : null}
          </div>
        ) : reminder.dueAt ? (
          <div className="todo-m">
            <span className={`pill ${dueTone(reminder.dueAt, nowMinute)}`}>
              <Clock3 className="i" aria-hidden="true" />
              <time dateTime={reminder.dueAt}>{formatReminderDateTime(reminder.dueAt, today)}</time>
            </span>
          </div>
        ) : null}
        {confirmingDelete ? (
          <div className="confirm" role="group" aria-label="确认删除事项" onKeyDown={handleConfirmationKeyDown}>
            <span>确认删除这项待办？删除后可以撤销。</span>
            <div className="r">
              <button className="btn btn-sm btn-line" type="button" autoFocus onClick={cancelDelete}>取消</button>
              <button className="btn btn-sm btn-danger-solid" type="button" onClick={onConfirmDelete}>删除</button>
            </div>
          </div>
        ) : null}
      </div>

      {confirmingDelete ? null : (
        <div className="todo-a">
          <button className="ibtn" type="button" aria-label={`编辑事项：${reminder.title}`} disabled={!hydrated} onClick={() => setEditing(true)}>
            <Pencil className="i" aria-hidden="true" />
          </button>
          <button id={deleteButtonId} className="ibtn bad" type="button" aria-label={`删除事项：${reminder.title}`} disabled={!hydrated} onClick={onRequestDelete}>
            <Trash2 className="i" aria-hidden="true" />
          </button>
        </div>
      )}
      {editing ? (
        <ReminderEditDialog
          reminder={reminder}
          onClose={closeEditor}
          onSaved={() => {
            notify({ message: "事项已更新", claimsSaved: true });
            closeEditor();
          }}
        />
      ) : null}
    </li>
  );
}

function toDateTimeInput(value: string | null) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  // Match the workbench's Shanghai dates and the store's datetime-local input boundary.
  const shanghaiDate = new Date(date.getTime() + 8 * 60 * 60 * 1000);
  return shanghaiDate.toISOString().slice(0, 16);
}

function ReminderEditDialog({
  reminder,
  onClose,
  onSaved,
}: {
  reminder: Reminder;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { hydrated, updateReminder } = useWorkbench();
  const dialogRef = useRef<HTMLElement>(null);
  const initialDueAt = toDateTimeInput(reminder.dueAt);
  const [title, setTitle] = useState(reminder.title);
  const [dueAt, setDueAt] = useState(initialDueAt);
  const [location, setLocation] = useState(reminder.location ?? "");
  const [errors, setErrors] = useState<{ title?: string; dueAt?: string; save?: string }>({});

  useDialog(true, dialogRef, onClose);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!hydrated) return;
    const nextErrors = {
      title: title.trim() ? undefined : "请填写事项名称。",
      dueAt: dueAt && Number.isNaN(new Date(dueAt).getTime())
        ? "请选择有效的日期与时间。"
        : undefined,
    };
    setErrors(nextErrors);
    if (Object.values(nextErrors).some(Boolean)) return;

    const saved = updateReminder(reminder.id, {
      title,
      dueAt: dueAt === initialDueAt ? reminder.dueAt ?? "" : dueAt,
      location,
    });
    if (!saved) {
      setErrors({ save: "未能保存事项，请检查内容或重新打开事项后重试。" });
      return;
    }
    onSaved();
  }

  return (
    <DialogPortal>
    <div className="dialog-backdrop" role="presentation" onMouseDown={onClose}>
      <section
        ref={dialogRef}
        className="dialog m-todo"
        role="dialog"
        aria-modal="true"
        aria-labelledby="edit-reminder-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="dialog-header">
          <span className="mchip"><TodoMark className="g" /></span>
          <div><h2 id="edit-reminder-title">编辑事项</h2></div>
          <button className="ibtn" type="button" aria-label="关闭编辑事项" onClick={onClose}><X className="i" aria-hidden="true" /></button>
        </div>
        <form className="dialog-body" onSubmit={submit} noValidate>
          <div className="form-grid">
            <div className="field field--wide">
              <label htmlFor="edit-reminder-name">事项<span className="req" aria-hidden="true">*</span></label>
              <input
                id="edit-reminder-name"
                className="input"
                data-autofocus
                required
                maxLength={160}
                value={title}
                aria-invalid={Boolean(errors.title)}
                aria-describedby={errors.title ? "edit-reminder-name-error" : undefined}
                onChange={(event) => {
                  setTitle(event.target.value);
                  setErrors((current) => ({ ...current, title: undefined, save: undefined }));
                }}
              />
              {errors.title ? <p id="edit-reminder-name-error" className="field-error" role="alert">{errors.title}</p> : null}
            </div>
            <div className="field field--wide">
              <label htmlFor="edit-reminder-due-at">日期与时间</label>
              <input
                id="edit-reminder-due-at"
                className="input"
                type="datetime-local"
                value={dueAt}
                aria-invalid={Boolean(errors.dueAt)}
                aria-describedby={errors.dueAt ? "edit-reminder-due-at-error" : undefined}
                onChange={(event) => {
                  setDueAt(event.target.value);
                  setErrors((current) => ({ ...current, dueAt: undefined, save: undefined }));
                }}
              />
              {errors.dueAt ? <p id="edit-reminder-due-at-error" className="field-error" role="alert">{errors.dueAt}</p> : null}
            </div>
            <div className="field field--wide">
              <label htmlFor="edit-reminder-location">地点</label>
              <input
                id="edit-reminder-location"
                className="input"
                maxLength={120}
                value={location}
                placeholder="可选"
                onChange={(event) => {
                  setLocation(event.target.value);
                  setErrors((current) => ({ ...current, save: undefined }));
                }}
              />
            </div>
          </div>
          {errors.save ? <p className="field-error" role="alert">{errors.save}</p> : null}
          <div className="form-actions">
            <button className="btn btn-sm btn-ghost" type="button" onClick={onClose}>取消</button>
            <button className="btn btn-sm btn-primary" type="submit" disabled={!hydrated}><Check className="i" aria-hidden="true" />保存修改</button>
          </div>
        </form>
      </section>
    </div>
    </DialogPortal>
  );
}
