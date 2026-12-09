"use client";

import type { PersonalKnowledgeEntry, ReadingKind } from "@ophth-workbench/shared";
import { Badge, Button } from "@ophth-workbench/ui";
import { ArrowRight, Download, Upload, X } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useId, useRef, useState, type ChangeEvent } from "react";

import { DialogPortal } from "@/components/dialog-portal";
import { CaseMark, LearnMark } from "@/components/navigation-icons";
import { getLocalIsoDate } from "@/lib/format";
import { downloadJsonText } from "@/lib/json-download";
import {
  createKnowledgePackage,
  KNOWLEDGE_PACKAGE_MAX_BYTES,
  parseKnowledgePackage,
  planKnowledgeImport,
  type KnowledgePackage,
} from "@/lib/knowledge-package";
import { useDialog } from "@/lib/use-dialog";
import { useWorkbench } from "@/lib/workbench-store";

import styles from "./knowledge-transfer.module.css";

type TransferProps = { kind: ReadingKind; entry?: PersonalKnowledgeEntry };
type ImportSuccess = { added: number; skipped: number; entries: PersonalKnowledgeEntry[] };
type ImportError = { message: string; needsRecovery?: boolean } | null;

function entryHref(entry: Pick<PersonalKnowledgeEntry, "id" | "kind">) {
  return `/${entry.kind === "case" ? "cases" : "learn"}/notes/${encodeURIComponent(entry.id)}`;
}

export function KnowledgeTransfer({ kind, entry, className = "btn btn-line" }: TransferProps & { className?: string }) {
  const { hydrated } = useWorkbench();
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);

  return (
    <>
      <button className={className} type="button" disabled={!hydrated} onClick={() => setOpen(true)}>
        <Download className="i" aria-hidden="true" />{entry ? "导出这份材料" : "导入 / 导出材料"}
      </button>
      {open ? <TransferDialog kind={kind} entry={entry} onClose={close} /> : null}
    </>
  );
}

function TransferDialog({ kind, entry, onClose }: TransferProps & { onClose: () => void }) {
  const { hydrated, personalEntries, readingRecords, persistenceStatus, importPersonalLibrary } = useWorkbench();
  const [mode, setMode] = useState<"import" | "export">(entry ? "export" : "import");
  const [includeReading, setIncludeReading] = useState(true);
  const [preview, setPreview] = useState<KnowledgePackage | null>(null);
  const [isReading, setIsReading] = useState(false);
  const [importError, setImportError] = useState<ImportError>(null);
  const [success, setSuccess] = useState<ImportSuccess | null>(null);
  const [exportFeedback, setExportFeedback] = useState<{ message: string; error: boolean } | null>(null);
  const dialogRef = useRef<HTMLElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const chooseFileRef = useRef<HTMLButtonElement>(null);
  const readerRef = useRef<FileReader | null>(null);
  const successRef = useRef<HTMLHeadingElement>(null);
  const id = useId();
  const title = entry ? "导出这份材料" : "导入 / 导出材料";
  const exportEntries = personalEntries.filter((item) => item.kind === kind && (!entry || item.id === entry.id));
  const plan = preview ? planKnowledgeImport(personalEntries, preview) : null;
  const skippedRows = plan?.rows.filter((row) => row.status !== "new") ?? [];
  const availableImportedEntries = success?.entries.flatMap((item) => {
    const current = personalEntries.find((local) => local.id === item.id);
    return current ? [current] : [];
  }) ?? [];

  useDialog(true, dialogRef, onClose);

  useEffect(() => () => {
    const reader = readerRef.current;
    readerRef.current = null;
    reader?.abort();
  }, []);

  function stopReading() {
    const reader = readerRef.current;
    readerRef.current = null;
    reader?.abort();
    setIsReading(false);
  }

  function changeMode(nextMode: "import" | "export") {
    stopReading();
    setMode(nextMode);
    setPreview(null);
    setImportError(null);
    setSuccess(null);
    setExportFeedback(null);
  }

  function cancelPreview() {
    stopReading();
    setPreview(null);
    setImportError(null);
    window.requestAnimationFrame(() => chooseFileRef.current?.focus());
  }

  function readFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    stopReading();
    setPreview(null);
    setImportError(null);
    setSuccess(null);
    if (file.size > KNOWLEDGE_PACKAGE_MAX_BYTES) {
      setImportError({ message: "文件超过 10 MB，未读取。请选择较小的个人材料 JSON 内容包。" });
      return;
    }

    const reader = new FileReader();
    readerRef.current = reader;
    setIsReading(true);
    function finishReading() {
      readerRef.current = null;
      setIsReading(false);
    }
    reader.onload = () => {
      if (readerRef.current !== reader) return;
      try {
        const candidate = typeof reader.result === "string" ? parseKnowledgePackage(reader.result) : null;
        if (candidate) setPreview(candidate);
        else setImportError({ message: "文件不是有效的个人材料内容包，或包含不受支持的记录。请选择导出的材料 JSON 文件。" });
      } catch {
        setImportError({ message: "无法校验这个内容包。当前材料未改变，请重新选择文件。" });
      }
      finishReading();
    };
    reader.onerror = () => {
      if (readerRef.current !== reader) return;
      finishReading();
      setImportError({ message: "无法读取这个文件。请重新选择文件后重试。" });
    };
    try {
      reader.readAsText(file);
    } catch {
      if (readerRef.current !== reader) return;
      finishReading();
      setImportError({ message: "无法读取这个文件。请重新选择文件后重试。" });
    }
  }

  function confirmImport() {
    if (!hydrated || !preview || !plan || plan.added === 0 || isReading) return;
    const result = importPersonalLibrary(preview);
    if (!result.ok) {
      setImportError(result.reason === "conflict"
        ? { message: "另一标签页已保存不同版本，材料尚未导入。本页与存储版本均已保留，请先在设置中处理。", needsRecovery: true }
        : result.reason === "recovery-needed"
        ? { message: "本地快照需要先恢复。现有材料与原快照保持不变；请在设置中处理后再导入。", needsRecovery: true }
        : result.reason === "storage"
          ? { message: "内容包未能保存到浏览器，现有材料保持不变。处理存储问题后，可再次确认合并导入。" }
          : { message: "内容包校验未通过，现有材料保持不变。请重新选择有效的材料内容包。" });
      return;
    }
    setSuccess({ added: result.added, skipped: result.skipped, entries: preview.personalEntries.filter((item) => result.addedIds.includes(item.id)) });
    setPreview(null);
    setImportError(null);
    window.requestAnimationFrame(() => successRef.current?.focus());
  }

  function exportPackage() {
    if (!hydrated || exportEntries.length === 0) return;
    try {
      const contentPackage = createKnowledgePackage(exportEntries, readingRecords, includeReading);
      const text = JSON.stringify(contentPackage, null, 2);
      if (new Blob([text]).size > KNOWLEDGE_PACKAGE_MAX_BYTES) {
        setExportFeedback({ error: true, message: "材料包超过 10 MB，请在材料详情中分篇导出。" });
        return;
      }
      downloadJsonText(text, `ophth-personal-${entry ? "entry" : kind}-${getLocalIsoDate(new Date(contentPackage.exportedAt))}.json`);
      setExportFeedback({ error: false, message: `已将 ${contentPackage.personalEntries.length} 篇材料与 ${contentPackage.readingRecords.length} 条阅读记录交给浏览器下载。` });
    } catch {
      setExportFeedback({ error: true, message: "这次没有导出成功。请保留当前页面，再次点击导出内容包重试。" });
    }
  }

  return (
    <DialogPortal>
    <div className="dialog-backdrop" role="presentation" onMouseDown={onClose}>
      <section ref={dialogRef} className={`dialog ${kind === "case" ? "m-case" : "m-learn"} ${styles.dialog}`} role="dialog" aria-modal="true" aria-labelledby={`${id}-title`} onMouseDown={(event) => event.stopPropagation()}>
        <header className="dialog-header">
          <span className="mchip">{kind === "case" ? <CaseMark className="g" /> : <LearnMark className="g" />}</span>
          <div><h2 id={`${id}-title`}>{title}</h2></div>
          <button className="ibtn" type="button" aria-label="关闭材料传输" onClick={onClose}><X className="i" aria-hidden="true" /></button>
        </header>
        <div className={`dialog-body ${styles.body}`}>
          {!entry ? (
            <div className="ptabs mod" role="group" aria-label="材料传输方式">
              <button type="button" aria-pressed={mode === "import"} onClick={() => changeMode("import")}>导入材料</button>
              <button type="button" aria-pressed={mode === "export"} onClick={() => changeMode("export")}>导出材料</button>
            </div>
          ) : null}

          {mode === "import" ? (
            <>
              <p className={styles.hint}>JSON 内容包可包含病例和学习材料，最大 10 MB，在本机校验。</p>
              <div className={styles.actions}>
                <input ref={fileInputRef} type="file" accept=".json,application/json" aria-label="选择个人材料 JSON 内容包" hidden onChange={readFile} />
                <Button ref={chooseFileRef} data-autofocus disabled={!hydrated} variant="secondary" leadingIcon={<Upload size={16} />} onClick={() => fileInputRef.current?.click()}>选择内容包</Button>
                {isReading ? <Button variant="ghost" onClick={cancelPreview}>取消读取</Button> : null}
              </div>
              {isReading ? <p className={styles.hint} role="status">正在读取并校验内容包…</p> : null}
              {importError ? <div className={styles.error} role="alert"><p>{importError.message}</p>{importError.needsRecovery ? <Link href="/settings" onClick={onClose}>前往设置处理本地快照</Link> : null}</div> : null}

              {preview && plan ? (
                <section className={styles.preview} aria-labelledby={`${id}-preview`}>
                  <h3 id={`${id}-preview`}>内容包导入预览</h3>
                  <dl className={styles.counts} aria-label="内容包记录数量">
                    <div><dt>病例材料</dt><dd>{preview.personalEntries.filter((item) => item.kind === "case").length}</dd></div>
                    <div><dt>学习材料</dt><dd>{preview.personalEntries.filter((item) => item.kind === "lesson").length}</dd></div>
                    <div><dt>包内阅读记录</dt><dd>{preview.readingRecords.length}</dd></div>
                  </dl>
                  <div className={styles.summary}>
                    <Badge tone="success">新增 {plan.added}</Badge>
                    <Badge tone="neutral">已存在 {plan.existing}</Badge>
                    <Badge tone={plan.conflicts ? "warning" : "neutral"}>冲突 {plan.conflicts}</Badge>
                  </div>
                  <p className={styles.hint}>仅导入新材料。同一 ID 的材料和阅读记录保留本地版本。</p>
                  {skippedRows.length ? (
                    <ul className={styles.entryList} aria-label="保留本地并跳过的材料">
                      {skippedRows.map((row) => {
                        const localEntry = personalEntries.find((item) => item.id === row.entry.id);
                        return <li key={row.entry.id}>
                          <div><strong>{row.entry.title}</strong>{row.status === "conflict" && localEntry?.title !== row.entry.title ? <small>本地标题：{localEntry?.title}</small> : null}</div>
                          <Badge tone={row.status === "conflict" ? "warning" : "neutral"}>{row.status === "conflict" ? "内容不同，保留本地" : "已存在，跳过"}</Badge>
                        </li>;
                      })}
                    </ul>
                  ) : null}
                  {plan.added === 0 ? <p className={styles.hint}>本次没有可新增材料，无需导入。</p> : null}
                  <div className={styles.actions}>
                    <Button variant="secondary" onClick={cancelPreview}>取消预览</Button>
                    <Button disabled={!hydrated || plan.added === 0} onClick={confirmImport}>确认合并导入</Button>
                  </div>
                </section>
              ) : null}

              {success ? (
                <section className={styles.preview} aria-labelledby={`${id}-success`}>
                  <h3 id={`${id}-success`} ref={successRef} tabIndex={-1}>内容包已导入</h3>
                  <p role="status">已新增 {success.added} 篇材料并保存到当前浏览器；跳过 {success.skipped} 篇已有或冲突材料。</p>
                  <ul className={styles.entryList} aria-label="本次新增材料">
                    {availableImportedEntries.map((item) => (
                      <li key={item.id}><Link href={entryHref(item)} onClick={onClose}><span><small>{item.kind === "case" ? "病例材料" : "学习材料"}</small><strong>{item.title}</strong></span><ArrowRight size={16} aria-hidden="true" /></Link></li>
                    ))}
                  </ul>
                </section>
              ) : null}
            </>
          ) : (
            <section className={styles.export} aria-labelledby={`${id}-export`}>
              <h3 id={`${id}-export`}>{entry ? entry.title : `导出全部${kind === "case" ? "病例" : "学习"}材料`}</h3>
              <p>{entry ? "导出当前这一份个人材料的正文与来源。" : `将当前${kind === "case" ? "病例" : "学习"}库的 ${exportEntries.length} 篇个人材料合并为一个内容包，不受列表筛选影响。`}</p>
              <label className={`switch ${styles.checkbox}`}>
                <input type="checkbox" checked={includeReading} onChange={(event) => { setIncludeReading(event.target.checked); setExportFeedback(null); }} />
                <span>包含收藏、笔记与阅读进度</span>
              </label>
              {persistenceStatus !== "saved" ? <p className={styles.hint}>当前有内容尚未保存到浏览器；本次导出使用当前页面中的材料与阅读记录。</p> : null}
              {exportEntries.length === 0 ? <p className={styles.hint}>当前没有可导出的个人材料。</p> : null}
              <Button disabled={!hydrated || exportEntries.length === 0} leadingIcon={<Download size={16} />} onClick={exportPackage}>导出内容包</Button>
              {exportFeedback ? <p className={exportFeedback.error ? styles.error : styles.hint} role={exportFeedback.error ? "alert" : "status"}>{exportFeedback.message}</p> : null}
            </section>
          )}
          <div className="form-actions"><Button variant="secondary" onClick={onClose}>关闭</Button></div>
        </div>
      </section>
    </div>
    </DialogPortal>
  );
}
