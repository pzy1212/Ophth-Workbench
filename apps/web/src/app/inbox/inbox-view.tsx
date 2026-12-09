"use client";

import {
  inboxItemKindLabels,
  inboxItemKinds,
  inboxItemStatusLabels,
  type InboxItem,
  type InboxItemKind,
  type InboxItemStatus,
} from "@ophth-workbench/shared";
import {
  Archive, BookOpen, Check, CircleHelp, FileText, Lightbulb, ListTodo, Pencil, Plus, RotateCcw, Search, Sparkles, Trash2, X,
} from "lucide-react";
import { useCallback, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";

import { DialogPortal } from "@/components/dialog-portal";
import { InboxMark } from "@/components/navigation-icons";
import { Capsule } from "@/components/spectrum/capsule";
import { Roll } from "@/components/spectrum/roll";
import { useActionToast } from "@/components/spectrum/toasts";
import { Donut, StackBars } from "@/components/spectrum/viz";
import { formatClock, formatShortDate, getLocalIsoDate } from "@/lib/format";
import { useDialog } from "@/lib/use-dialog";
import { useWorkbench } from "@/lib/workbench-store";
import { useWorkbenchDate } from "@/lib/use-workbench-date";

type InboxFilter = InboxItemStatus | "all";

const filters: readonly { value: InboxFilter; label: string }[] = [
  { value: "unprocessed", label: "待整理" },
  { value: "filed", label: "已归档" },
  { value: "dismissed", label: "已忽略" },
  { value: "all", label: "全部" },
];

/** 每种记录对应的模块色与图标：论文想法归项目、临床问题归病例、待查疾病归学习…… */
export const inboxKindStyles: Record<InboxItemKind, { module: string; color: string }> = {
  "paper-idea": { module: "m-proj", color: "indigo-400" },
  "clinical-question": { module: "m-case", color: "coral-400" },
  "disease-to-learn": { module: "m-learn", color: "violet-400" },
  todo: { module: "m-todo", color: "leaf-400" },
  "literature-id": { module: "m-inbox", color: "sky-400" },
  inspiration: { module: "m-cal", color: "amber-400" },
};

export function KindIcon({ kind }: { kind: InboxItemKind }) {
  switch (kind) {
    case "paper-idea": return <Lightbulb className="i" aria-hidden="true" />;
    case "clinical-question": return <CircleHelp className="i" aria-hidden="true" />;
    case "disease-to-learn": return <BookOpen className="i" aria-hidden="true" />;
    case "todo": return <ListTodo className="i" aria-hidden="true" />;
    case "literature-id": return <Search className="i" aria-hidden="true" />;
    case "inspiration": return <Sparkles className="i" aria-hidden="true" />;
    default: return <FileText className="i" aria-hidden="true" />;
  }
}

function shiftIso(date: string, days: number) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const weekdayShort = ["日", "一", "二", "三", "四", "五", "六"];

export function InboxView() {
  const { addInboxItem, hydrated, inboxItems, removeInboxItem, restoreInboxItem, updateInboxItem, updateInboxStatus, persistenceStatus } = useWorkbench();
  const [filter, setFilter] = useState<InboxFilter>("unprocessed");
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<InboxItem | null>(null);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const today = useWorkbenchDate() ?? getLocalIsoDate();
  const notify = useActionToast(persistenceStatus);
  const closeForm = useCallback(() => setIsFormOpen(false), []);

  const counts = useMemo(() => ({
    all: inboxItems.length,
    unprocessed: inboxItems.filter((item) => item.status === "unprocessed").length,
    filed: inboxItems.filter((item) => item.status === "filed").length,
    dismissed: inboxItems.filter((item) => item.status === "dismissed").length,
  }), [inboxItems]);

  const visibleItems = useMemo(() => [...inboxItems]
    .filter((item) => filter === "all" || item.status === filter)
    .sort((left, right) => Date.parse(right.capturedAt) - Date.parse(left.capturedAt)), [filter, inboxItems]);

  const capturedToday = inboxItems.filter((item) => getLocalIsoDate(new Date(item.capturedAt)) === today).length;
  const kindCounts = inboxItemKinds.map((kind) => ({ kind, count: inboxItems.filter((item) => item.kind === kind).length }));
  const usedKinds = kindCounts.filter((k) => k.count > 0);
  const days = Array.from({ length: 7 }, (_, i) => shiftIso(today, i - 6));
  const perDay = days.map((day) => inboxItems.filter((item) => getLocalIsoDate(new Date(item.capturedAt)) === day));

  const changeStatus = (item: InboxItem, status: InboxItemStatus) => {
    if (!hydrated) return;
    const previous = item.status;
    updateInboxStatus(item.id, status);
    setConfirmingId(null);
    notify({
      message: status === "filed" ? "已归档" : status === "dismissed" ? "已忽略" : "已移回待整理",
      claimsSaved: true,
      undo: () => updateInboxStatus(item.id, previous),
    });
    const focusId = filter === "all" || filter === status ? `edit-inbox-${item.id}` : null;
    window.requestAnimationFrame(() => (focusId ? document.getElementById(focusId) : document.querySelector<HTMLElement>(".page.m-inbox .cap-main"))?.focus());
  };

  const confirmDelete = (item: InboxItem) => {
    if (!hydrated) return;
    const removed = removeInboxItem(item.id);
    setConfirmingId(null);
    if (!removed) {
      notify({ message: "该记录已不存在", tone: "warn" });
      return;
    }
    notify({
      message: "已删除记录",
      claimsSaved: true,
      focusUndo: true,
      undo: () => {
        const restored = restoreInboxItem(removed);
        setFilter(removed.status);
        notify(restored ? { message: "已恢复刚才删除的完整记录", claimsSaved: true } : { message: "该记录已经存在", tone: "warn" });
        window.requestAnimationFrame(() => document.getElementById(`edit-inbox-${removed.id}`)?.focus());
      },
    });
  };

  const currentLabel = filters.find((f) => f.value === filter)?.label ?? "全部";

  return (
    <div className="page m-inbox">
      <header className="ph">
        <span className="mchip mchip-lg"><InboxMark className="g" /></span>
        <div className="ph-t"><h1>收件箱</h1></div>
        <div className="ph-act">
          <button className="btn btn-primary" type="button" disabled={!hydrated} onClick={() => { setEditingItem(null); setIsFormOpen(true); }}>
            <Plus className="i" aria-hidden="true" />新增记录
          </button>
        </div>
      </header>

      {!hydrated ? (
        <section className="w" role="status" aria-live="polite">
          <span className="sk" style={{ height: "1.25rem", width: "30%" }} />
          <span className="sk" style={{ height: "6rem" }} />
          <span className="vh">正在读取本地收件箱</span>
        </section>
      ) : (
        <>
          <div className="grid">
            <div className="kpi m-inbox s3">
              <span className="k"><InboxMark className="g" />待整理</span>
              <span className="v"><Roll value={counts.unprocessed} /><small>条</small></span>
              <span className="s">今天新增 {capturedToday} 条</span>
            </div>
            <section className="w s3 ib-mini" aria-labelledby="ib-state">
              <header className="w-h"><h2 id="ib-state">整理状态</h2><span className="sp" /><span className="sub">全部捕捉 <Roll value={counts.all} /></span></header>
              <span className="pipe ib-pipe" role="img" aria-label={`待整理 ${counts.unprocessed}，已归档 ${counts.filed}，已忽略 ${counts.dismissed}`}>
                <i style={{ flex: `${counts.unprocessed} 1 0`, background: "var(--sky-500)" }} />
                <i style={{ flex: `${counts.filed} 1 0`, background: "var(--leaf-500)" }} />
                <i style={{ flex: `${counts.dismissed} 1 0`, background: "var(--slate-400)" }} />
              </span>
              <ul className="role-list">
                <li><span className="lg-i"><i style={{ background: "var(--sky-500)" }} />待整理</span><b><Roll value={counts.unprocessed} /></b></li>
                <li><span className="lg-i"><i style={{ background: "var(--leaf-500)" }} />已归档</span><b><Roll value={counts.filed} /></b></li>
                <li><span className="lg-i"><i style={{ background: "var(--slate-400)" }} />已忽略</span><b><Roll value={counts.dismissed} /></b></li>
              </ul>
            </section>
            <section className="w s3 ib-mini" aria-labelledby="ib-kind">
              <header className="w-h"><h2 id="ib-kind">类型</h2><span className="sp" /><span className="sub">{counts.all} 条</span></header>
              <div className="ib-kinds">
                <Donut size={92} stroke={13} parts={kindCounts.map(({ kind, count }) => ({ value: count, color: inboxKindStyles[kind].color }))}>
                  <span className="ring-c"><b><Roll value={counts.all} /></b></span>
                </Donut>
                <div className="legend ib-legend" aria-label={usedKinds.map(({ kind, count }) => `${inboxItemKindLabels[kind]} ${count}`).join("，") || "暂无记录"}>
                  {(usedKinds.length ? usedKinds : kindCounts.slice(0, 3)).map(({ kind, count }) => (
                    <span key={kind}><i style={{ background: `var(--${inboxKindStyles[kind].color})` }} />{inboxItemKindLabels[kind]} <b><Roll value={count} /></b></span>
                  ))}
                </div>
              </div>
            </section>
            <section className="w s3 ib-mini" aria-labelledby="ib-days">
              <header className="w-h"><h2 id="ib-days">近 7 天捕捉</h2></header>
              <StackBars
                height={104}
                keys={days}
                labels={days.map((day) => weekdayShort[new Date(`${day}T12:00:00Z`).getUTCDay()]!)}
                highlight={6}
                max={Math.max(2, ...perDay.map((items) => items.length))}
                series={inboxItemKinds.map((kind) => ({ name: inboxItemKindLabels[kind], color: inboxKindStyles[kind].color, values: perDay.map((items) => items.filter((item) => item.kind === kind).length) }))}
                ariaLabel={`近 7 天每天捕捉的记录：${days.map((day, i) => `${formatShortDate(day)} ${perDay[i]!.length} 条`).join("；")}`}
              />
            </section>
          </div>

          <div className="sec-t">
            <Capsule
              label="按状态筛选"
              value={filter}
              options={filters.map((f) => ({ value: f.value, label: f.label, sub: String(counts[f.value]) }))}
              face={{ title: currentLabel, sub: `${counts[filter]} 条` }}
              onChange={(value) => { setFilter(value); setConfirmingId(null); }}
            />
          </div>

          {visibleItems.length === 0 ? (
            <p className="rec-empty"><span className="empty-dot" aria-hidden="true" />{filter === "unprocessed" ? "这里已经整理干净" : "当前状态下没有记录"}</p>
          ) : (
            <ol className="ib-list" aria-label="捕捉记录">
              {visibleItems.map((item) => (
                <InboxRow
                  item={item}
                  key={item.id}
                  today={today}
                  confirming={confirmingId === item.id}
                  onArchive={() => changeStatus(item, "filed")}
                  onDismiss={() => changeStatus(item, "dismissed")}
                  onRestore={() => changeStatus(item, "unprocessed")}
                  onEdit={() => { setConfirmingId(null); setEditingItem(item); setIsFormOpen(true); }}
                  onRequestDelete={() => setConfirmingId(item.id)}
                  onCancelDelete={() => setConfirmingId(null)}
                  onConfirmDelete={() => confirmDelete(item)}
                />
              ))}
            </ol>
          )}
        </>
      )}

      {isFormOpen ? (
        <InboxEntryDialog
          item={editingItem}
          onClose={closeForm}
          onSave={(kind, content) => {
            if (!hydrated) return false;
            if (editingItem) {
              if (!updateInboxItem(editingItem.id, kind, content)) return false;
              notify({ message: "记录已更新", claimsSaved: true });
            } else {
              addInboxItem(kind, content);
              setFilter("unprocessed");
              notify({ message: "新记录已保存到待整理", claimsSaved: true });
            }
            closeForm();
            return true;
          }}
        />
      ) : null}
    </div>
  );
}

function InboxRow({ confirming, item, onArchive, onCancelDelete, onConfirmDelete, onDismiss, onEdit, onRequestDelete, onRestore, today }: {
  confirming: boolean;
  item: InboxItem;
  onArchive: () => void;
  onCancelDelete: () => void;
  onConfirmDelete: () => void;
  onDismiss: () => void;
  onEdit: () => void;
  onRequestDelete: () => void;
  onRestore: () => void;
  today: string;
}) {
  const capturedDate = getLocalIsoDate(new Date(item.capturedAt));
  const dateLabel = capturedDate === today ? "今天" : formatShortDate(capturedDate);
  const statusTone = item.status === "filed" ? "ok" : item.status === "unprocessed" ? "info" : "";
  const deleteButtonId = `delete-inbox-${item.id}`;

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

  return (
    <li className={`ib-card ${inboxKindStyles[item.kind].module}`}>
      <span className="mchip"><KindIcon kind={item.kind} /></span>
      <article aria-labelledby={`inbox-item-${item.id}`}>
        <div className="chips">
          <span className="pill mod">{inboxItemKindLabels[item.kind]}</span>
          <span className={`pill${statusTone ? ` ${statusTone}` : ""}`}>{inboxItemStatusLabels[item.status]}</span>
          <time className="date" dateTime={item.capturedAt}>{dateLabel} {formatClock(item.capturedAt)}</time>
        </div>
        <h3 className="ib-c" id={`inbox-item-${item.id}`}>{item.content}</h3>
        {item.sourceContext ? <p className="ib-src">来源：{item.sourceContext}</p> : null}
        {confirming ? (
          <div className="confirm" role="group" aria-label="确认删除记录" onKeyDown={handleConfirmationKeyDown}>
            <span>确认删除这条记录？删除后可以撤销。</span>
            <div className="r">
              <button className="btn btn-sm btn-line" type="button" autoFocus onClick={cancelDelete}>取消</button>
              <button className="btn btn-sm btn-danger-solid" type="button" onClick={onConfirmDelete}>删除</button>
            </div>
          </div>
        ) : null}
      </article>
      {confirming ? null : (
        <div className="ib-a">
          <button id={`edit-inbox-${item.id}`} className="ibtn" type="button" aria-label={`编辑记录：${item.content}`} onClick={onEdit}><Pencil className="i" aria-hidden="true" /></button>
          {item.status === "unprocessed" ? (
            <>
              <button className="btn btn-sm btn-line" type="button" onClick={onArchive}><Archive className="i" aria-hidden="true" />归档</button>
              <button className="btn btn-sm btn-ghost" type="button" onClick={onDismiss}>忽略</button>
            </>
          ) : (
            <button className="btn btn-sm btn-line" type="button" onClick={onRestore}><RotateCcw className="i" aria-hidden="true" />移回待整理</button>
          )}
          <button id={deleteButtonId} className="ibtn bad" type="button" aria-label={`删除记录：${item.content}`} onClick={onRequestDelete}><Trash2 className="i" aria-hidden="true" /></button>
        </div>
      )}
    </li>
  );
}

function InboxEntryDialog({ item, onClose, onSave }: {
  item: InboxItem | null;
  onClose: () => void;
  onSave: (kind: InboxItemKind, content: string) => boolean;
}) {
  const dialogRef = useRef<HTMLElement>(null);
  const [kind, setKind] = useState<InboxItemKind>(item?.kind ?? "todo");
  const [content, setContent] = useState(item?.content ?? "");
  const [error, setError] = useState("");

  const close = useCallback(() => {
    setError("");
    onClose();
  }, [onClose]);

  useDialog(true, dialogRef, close);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!content.trim()) {
      setError("请先写下要保留的内容。");
      return;
    }
    try {
      if (!onSave(kind, content.trim())) setError("未能保存记录，请检查内容或重新打开记录后重试。");
    } catch {
      setError("未能保存记录，请检查类型和内容后重试。");
    }
  };

  return (
    <DialogPortal>
    <div className="dialog-backdrop" role="presentation" onMouseDown={close}>
      <section ref={dialogRef} className="dialog m-inbox" role="dialog" aria-modal="true" aria-labelledby="inbox-entry-title" onMouseDown={(event) => event.stopPropagation()}>
        <div className="dialog-header">
          <span className="mchip"><InboxMark className="g" /></span>
          <div><h2 id="inbox-entry-title">{item ? "编辑记录" : "新增记录"}</h2></div>
          <button className="ibtn" type="button" aria-label={item ? "关闭编辑记录" : "关闭新增记录"} onClick={close}><X className="i" aria-hidden="true" /></button>
        </div>
        <form className="dialog-body" onSubmit={submit} noValidate>
          <div className="qtypes qtypes-3" role="radiogroup" aria-label="类型">
            {inboxItemKinds.map((value) => (
              <label key={value} className={inboxKindStyles[value].module}>
                <input className="vh" type="radio" name="inbox-kind" value={value} checked={kind === value} onChange={() => setKind(value)} />
                <span className="mchip"><KindIcon kind={value} /></span>{inboxItemKindLabels[value]}
              </label>
            ))}
          </div>
          <div className="field">
            <label htmlFor="inbox-content">内容<span className="req" aria-hidden="true">*</span></label>
            <textarea
              data-autofocus
              className="textarea"
              id="inbox-content"
              required
              value={content}
              placeholder="写下一件待办、一个问题或一条研究灵感"
              aria-invalid={Boolean(error)}
              aria-describedby={error ? "inbox-content-error" : undefined}
              onChange={(event) => {
                setContent(event.target.value);
                if (error) setError("");
              }}
            />
            {error ? <p className="field-error" id="inbox-content-error" role="alert">{error}</p> : null}
          </div>
          <div className="form-actions">
            <button className="btn btn-sm btn-ghost" type="button" onClick={close}>取消</button>
            <button className="btn btn-sm btn-primary" type="submit">{item ? <Check className="i" aria-hidden="true" /> : <Plus className="i" aria-hidden="true" />}{item ? "保存修改" : "保存到待整理"}</button>
          </div>
        </form>
      </section>
    </div>
    </DialogPortal>
  );
}
