"use client";

import { Bookmark, Check, Pencil, Play, RotateCcw } from "lucide-react";
import { useCallback, useId, useRef, useState, type ReactNode, type RefObject } from "react";

import { formatShortDate } from "@/lib/format";
import { useWorkbench } from "@/lib/workbench-store";


type ReadingControlsProps = {
  kind: "case" | "lesson";
  contentId: string;
  contentTitle?: string;
  /** 面板里额外的一行（例如来源数量与“重新读取”）。 */
  extra?: ReactNode;
};

const statusLabels = {
  case: { queued: "待阅读", "in-progress": "阅读中", completed: "已读完" },
  lesson: { queued: "待学习", "in-progress": "学习中", completed: "已学完" },
} as const;

export function ReadingControls({ kind, contentId, contentTitle, extra }: ReadingControlsProps) {
  const {
    hydrated,
    persistenceStatus,
    readingRecords,
    updateReadingRecord,
  } = useWorkbench();
  const record = readingRecords.find(
    (item) => item.kind === kind && item.contentId === contentId,
  );
  const status = record?.status ?? "queued";
  const [announcement, setAnnouncement] = useState("");
  const [error, setError] = useState("");
  const restoreNoteFocusRef = useRef(false);
  const headingId = useId();
  const verb = kind === "case" ? "阅读" : "学习";
  const titlePatch = contentTitle === undefined ? {} : { contentTitle };

  function changeStatus() {
    if (!hydrated) return;
    const nextStatus = status === "in-progress" ? "completed" : "in-progress";
    if (!updateReadingRecord(kind, contentId, { ...titlePatch, status: nextStatus })) {
      setError("进度未能更新，请重试。");
      return;
    }
    setError("");
    setAnnouncement(nextStatus === "completed" ? "已标记完成" : `已开始${verb}`);
  }

  return (
    <section className="hero-side reading-side" aria-labelledby={headingId} aria-busy={!hydrated}>
      <div className="row">
        <h2 id={headingId} className="rs-h">我的{verb}</h2>
        {hydrated ? (
          <span className={`pill ${status === "completed" ? "ok" : status === "in-progress" ? "info dot" : "line"}`}>
            {status === "completed" ? <Check className="i" aria-hidden="true" /> : null}{statusLabels[kind][status]}
          </span>
        ) : <span className="sub">正在读取进度</span>}
      </div>
      {hydrated && record?.completedAt ? (
        <div className="row"><span>完成于</span><b><time dateTime={record.completedAt}>{formatShortDate(record.completedAt)}</time></b></div>
      ) : hydrated && record?.startedAt ? (
        <div className="row"><span>开始于</span><b><time dateTime={record.startedAt}>{formatShortDate(record.startedAt)}</time></b></div>
      ) : null}
      {extra}
      <div className="acts">
        <button
          className="btn btn-sm btn-line"
          type="button"
          disabled={!hydrated}
          aria-pressed={record?.bookmarked ?? false}
          onClick={() => {
            if (!hydrated) return;
            const bookmarked = !record?.bookmarked;
            if (!updateReadingRecord(kind, contentId, { ...titlePatch, bookmarked })) {
              setError("收藏未能更新，请重试。");
              return;
            }
            setError("");
            setAnnouncement(bookmarked ? "已收藏" : "已取消收藏");
          }}
        >
          <Bookmark className="i" fill={record?.bookmarked ? "currentColor" : "none"} aria-hidden="true" />{record?.bookmarked ? "已收藏" : "收藏"}
        </button>
        <button
          className={`btn ${status === "completed" ? "btn-line" : "btn-primary"}${status === "in-progress" ? " rs-complete" : ""}`}
          type="button"
          disabled={!hydrated}
          onClick={changeStatus}
        >
          {status === "completed" ? <RotateCcw className="i" aria-hidden="true" /> : status === "in-progress" ? <Check className="i" aria-hidden="true" /> : <Play className="i" aria-hidden="true" />}
          {status === "completed" ? "重新打开" : status === "in-progress" ? "标记完成" : `开始${verb}`}
        </button>
      </div>

      <div className="rs-feedback" aria-live="polite" role="status">
        {announcement
          ? persistenceStatus === "saved"
            ? announcement
            : `${announcement.replace("已保存", "已更新")}；修改仅保留在当前页面，尚未写入浏览器。`
          : null}
      </div>
      {error ? <p className="field-error" role="alert">{error}</p> : null}
      <NoteEditor
        key={JSON.stringify([kind, contentId])}
        note={record?.note ?? ""}
        hydrated={hydrated}
        restoreFocusRef={restoreNoteFocusRef}
        onSave={(note) => {
          if (!hydrated || !updateReadingRecord(kind, contentId, { ...titlePatch, note: note.trim() || null })) {
            setError("笔记未能保存，请重试。");
            return false;
          }
          setError("");
          setAnnouncement("笔记已保存");
          return true;
        }}
      />
    </section>
  );
}

function NoteEditor({
  note,
  hydrated,
  restoreFocusRef,
  onSave,
}: {
  note: string;
  hydrated: boolean;
  restoreFocusRef: RefObject<boolean>;
  onSave: (value: string) => boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(note);
  const [baseline, setBaseline] = useState(note);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fieldId = useId();
  const focusEditor = useCallback((node: HTMLTextAreaElement | null) => {
    textareaRef.current = node;
    node?.focus();
  }, []);
  const focusEditButton = useCallback((node: HTMLButtonElement | null) => {
    if (node && restoreFocusRef.current) {
      node.focus();
      restoreFocusRef.current = false;
    }
  }, [restoreFocusRef]);
  // Follow saved notes only while there is no local draft to preserve.
  if (note !== baseline && (!editing || draft === baseline)) {
    setBaseline(note);
    setDraft(note);
  }
  const conflict = editing && draft !== baseline && note !== baseline;

  return (
    <div className="rs-note">
      <div className="row">
        <h3>个人笔记</h3>
        {!editing ? (
          <button
            ref={focusEditButton}
            className="btn btn-sm btn-ghost"
            type="button"
            disabled={!hydrated}
            onClick={() => { setBaseline(note); setDraft(note); setEditing(true); }}
          >
            <Pencil className="i" aria-hidden="true" />{note ? "编辑笔记" : "添加笔记"}
          </button>
        ) : null}
      </div>
      {editing ? (
        <form
          className="rs-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (!hydrated || conflict) return;
            restoreFocusRef.current = true;
            if (onSave(draft)) setEditing(false);
            else restoreFocusRef.current = false;
          }}
        >
          <label className="visually-hidden" htmlFor={fieldId}>个人笔记</label>
          <textarea
            ref={focusEditor}
            className="textarea"
            id={fieldId}
            value={draft}
            disabled={!hydrated}
            rows={4}
            placeholder="记下要点、疑问或下一次要回看的内容。"
            onChange={(event) => setDraft(event.target.value)}
          />
          {conflict ? <div className="notice notice-col" role="alert">
            <span>笔记已有更新，你的草稿已保留。选择使用哪一份后再保存。</span>
            <span className="rs-latest">最新笔记：{note || "（空白）"}</span>
            <div className="r">
              <button className="btn btn-sm btn-line" type="button" onClick={() => {
                setBaseline(note);
                setDraft(note);
                textareaRef.current?.focus();
              }}>载入最新笔记</button>
              <button className="btn btn-sm btn-ghost" type="button" onClick={() => {
                setBaseline(note);
                textareaRef.current?.focus();
              }}>使用我的草稿</button>
            </div>
            <span>使用草稿后保存会替换最新笔记。</span>
          </div> : null}
          <div className="r">
            <button className="btn btn-sm btn-primary" type="submit" disabled={!hydrated || conflict}><Check className="i" aria-hidden="true" />保存笔记</button>
            <button className="btn btn-sm btn-ghost" type="button" onClick={() => {
              restoreFocusRef.current = true;
              setDraft(note);
              setEditing(false);
            }}>取消</button>
          </div>
        </form>
      ) : note ? <p className="rs-note-text">{note}</p> : <p className="sub">暂无</p>}
    </div>
  );
}
