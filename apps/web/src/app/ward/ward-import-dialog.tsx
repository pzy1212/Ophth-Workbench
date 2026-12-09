"use client";

import type { WardRole } from "@ophth-workbench/shared";
import { Plus, Upload, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ClipboardEvent, type DragEvent } from "react";

import { DialogPortal } from "@/components/dialog-portal";
import { WardMark } from "@/components/navigation-icons";
import { useDialog } from "@/lib/use-dialog";
import type { AddWardEncounterInput } from "@/lib/workbench-store";

import { isWardRecognition, parseWardTable, selectedWardInputs, type WardDraft, type WardRecognition } from "./ward-import";
import styles from "./ward.module.css";

export function WardImportDialog({ initialDate, onClose, onSave }: { initialDate: string; onClose: () => void; onSave: (date: string, inputs: AddWardEncounterInput[]) => void }) {
  const ref = useRef<HTMLElement>(null);
  const active = useRef<AbortController | null>(null);
  const [date, setDate] = useState(initialDate);
  const [rows, setRows] = useState<WardDraft[]>([]);
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [imageUrl, setImageUrl] = useState("");
  const [loading, setLoading] = useState(false);
  const [provider, setProvider] = useState<"local" | "codex">("local");
  const [error, setError] = useState("");
  const [showText, setShowText] = useState(false);
  const [dragging, setDragging] = useState(false);

  const close = useCallback(() => {
    active.current?.abort();
    onClose();
  }, [onClose]);

  useDialog(true, ref, close);
  useEffect(() => () => { if (imageUrl) URL.revokeObjectURL(imageUrl); }, [imageUrl]);
  useEffect(() => () => active.current?.abort(), []);

  function accept(value: WardRecognition) {
    if (value.date) setDate(value.date);
    setRows(value.rows.map((row, index) => ({ ...row, key: `row-${index}`, roles: [] })));
    setError(value.date ? "" : "表中日期未识别，请选择本次记录日期。");
  }

  async function recognize(image: File, method: "local" | "codex" = "local") {
    if (!/^image\/(png|jpeg|webp)$/.test(image.type) || image.size > 8 * 1024 * 1024) {
      setError("请选择 8 MB 以内的 PNG、JPG 或 WebP 图片。");
      return;
    }
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    if (file !== image) {
      setFile(image);
      setImageUrl(URL.createObjectURL(image));
      setRows([]);
    }
    setProvider(method);
    setLoading(true);
    setError("");
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = reject;
        reader.onload = () => resolve(String(reader.result));
        reader.readAsDataURL(image);
      });
      if (controller.signal.aborted) return;
      const response = await fetch("/api/sync/ward/recognize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        cache: "no-store",
        signal: controller.signal,
        body: JSON.stringify({ image: dataUrl, provider: method }),
      });
      const value: unknown = await response.json();
      if (controller.signal.aborted) return;
      if (!response.ok || !isWardRecognition(value)) {
        const code = value && typeof value === "object" && "error" in value ? value.error : null;
        throw new Error(
          response.status === 429
            ? "正在识别另一张图片，请稍后重试。"
            : code === "provider_auth_required"
              ? "Codex 登录已失效，请在本机 Codex 重新登录后重试。"
              : code === "provider_budget_exhausted"
                ? "Codex 账号当前额度不足，请稍后重试或使用本机识别。"
                : code === "provider_timeout"
                  ? "Codex 识别超时，请重试。"
                  : response.status === 503
                    ? (method === "codex" ? "Codex 暂时不可用，可使用本机识别或粘贴文字。" : "本机识别暂时不可用，可用 Codex 识别或粘贴文字。")
                    : "没有识别清楚，可用 Codex 识别或粘贴表格文字。",
        );
      }
      accept(value);
    } catch (failure) {
      if (!controller.signal.aborted) {
        setError(failure instanceof Error && failure.message.length < 100 ? failure.message : "图片未能识别，请重试。");
      }
    } finally {
      if (active.current === controller) setLoading(false);
    }
  }

  function paste(event: ClipboardEvent) {
    const image = [...event.clipboardData.files].find((item) => item.type.startsWith("image/"));
    if (image) {
      event.preventDefault();
      void recognize(image);
    }
  }

  function handleDragOver(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
    if (!dragging) setDragging(true);
  }

  function handleDragLeave(event: DragEvent<HTMLDivElement>) {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      setDragging(false);
    }
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    const files = Array.from(event.dataTransfer?.files ?? []);
    const dropped = files.find((item) => item.type.startsWith("image/")) ?? files[0];
    if (dropped) void recognize(dropped);
  }

  function update(key: string, patch: Partial<WardDraft>) {
    setRows((current) => current.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  }

  function toggle(row: WardDraft, role: WardRole) {
    update(row.key, {
      roles: row.roles.includes(role) ? row.roles.filter((item) => item !== role) : [...row.roles, role],
    });
  }

  const selected = rows.filter((row) => row.roles.length).length;
  const hasSplit = Boolean(imageUrl && rows.length > 0);

  const sourceImage = imageUrl ? (
    <details className={styles.sourceImage} open={hasSplit}>
      <summary>查看原图</summary>
      {/* Blob images stay in this browser. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={imageUrl} alt="待导入排班表" />
    </details>
  ) : null;

  const tableContent = rows.length ? (
    <>
      <p className={styles.importHint}>请核对识别结果，管床和一助可同时勾选。</p>
      <fieldset disabled={loading} className={styles.importFields}>
        <div className={styles.importTableWrap}>
          <table className={styles.importTable}>
            <thead>
              <tr>
                <th>姓名</th>
                <th>诊断</th>
                <th>上级教授</th>
                <th>管床</th>
                <th>一助</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, index) => (
                <tr key={row.key} data-selected={row.roles.length > 0}>
                  <td>
                    <input
                      className="input input-sm"
                      aria-label={`第${index + 1}行姓名`}
                      value={row.patientName}
                      onChange={(event) => update(row.key, { patientName: event.target.value })}
                    />
                  </td>
                  <td>
                    <textarea
                      className="textarea"
                      aria-label={`第${index + 1}行诊断`}
                      value={row.primaryDiagnosis}
                      onChange={(event) => update(row.key, { primaryDiagnosis: event.target.value })}
                    />
                  </td>
                  <td>
                    <input
                      className="input input-sm"
                      aria-label={`第${index + 1}行教授`}
                      value={row.supervisingProfessor}
                      onChange={(event) => update(row.key, { supervisingProfessor: event.target.value })}
                    />
                  </td>
                  <td>
                    <input
                      className="chk"
                      type="checkbox"
                      aria-label={`第${index + 1}行管床`}
                      checked={row.roles.includes("primary-care")}
                      onChange={() => toggle(row, "primary-care")}
                    />
                  </td>
                  <td>
                    <input
                      className="chk"
                      type="checkbox"
                      aria-label={`第${index + 1}行一助`}
                      checked={row.roles.includes("first-assistant")}
                      onChange={() => toggle(row, "first-assistant")}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </fieldset>
      <div className={styles.tableActions}>
        <button
          className="btn btn-sm btn-ghost"
          type="button"
          disabled={loading}
          onClick={() => setRows([...rows, { key: `manual-${Date.now()}`, patientName: "", primaryDiagnosis: "", supervisingProfessor: rows[0]?.supervisingProfessor ?? "", roles: [] }])}
        >
          <Plus className="i" aria-hidden="true" />
          补一行
        </button>
      </div>
    </>
  ) : null;

  return (
    <DialogPortal>
    <div className="dialog-backdrop" role="presentation" onMouseDown={close}>
      <section
        className={`dialog m-ward ${styles.importDialog}`}
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby="ward-import-title"
        onMouseDown={(event) => event.stopPropagation()}
        onPaste={paste}
      >
        <header className="dialog-header">
          <span className="mchip"><WardMark className="g" /></span>
          <div><h2 id="ward-import-title">导入排班表</h2></div>
          <button className="ibtn" type="button" aria-label="关闭导入" onClick={close}>
            <X className="i" aria-hidden="true" />
          </button>
        </header>

        <div className={`dialog-body ${styles.importBody}`}>
          <div
            className={`${styles.dropZone}${dragging ? ` ${styles.dropZoneActive}` : ""}`}
            data-dropzone="true"
            data-dragging={dragging ? "true" : undefined}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
          >
            <span className={styles.dropIcon} aria-hidden="true"><Upload className="i" /></span>
            <div className={styles.dropCopy}>
              <strong>{dragging ? "松开以识别排班表图片" : file ? file.name : "拖入、粘贴或选择排班表图片"}</strong>
              <span className={styles.dropSub}>PNG、JPG 或 WebP，最大 8 MB</span>
            </div>
            <div className={styles.dropActions}>
              <label className={styles.fileButton}>
                <Upload className="i" aria-hidden="true" />
                选择表格图片
                <input
                  data-autofocus
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  aria-label="选择表格图片"
                  onChange={(event) => {
                    const image = event.target.files?.[0];
                    if (image) void recognize(image);
                  }}
                />
              </label>
              {file ? (
                <button className="btn btn-sm btn-soft" type="button" disabled={loading} onClick={() => void recognize(file, "codex")}>
                  用 Codex 识别
                </button>
              ) : null}
            </div>
          </div>

          <div className={styles.importTools}>
            <button className="btn btn-sm btn-line" type="button" onClick={() => setShowText(!showText)}>
              {showText ? "收起文字输入" : "粘贴表格文字"}
            </button>
            <label className={styles.dateField}>
              <span>记录日期</span>
              <input className="input input-sm" type="date" aria-label="导入记录日期" value={date} onChange={(event) => setDate(event.target.value)} />
            </label>
          </div>

          {file ? <p className={styles.importHint}>默认在本机识别；点击 Codex 时，这张图片会发送给 OpenAI，使用你的 Codex 登录。</p> : null}

          {showText ? (
            <div className={styles.pasteArea}>
              <label htmlFor="ward-table-text">从表格复制姓名、诊断、教授三列，也可连同表头一起粘贴</label>
              <textarea id="ward-table-text" className="textarea" value={text} onChange={(event) => setText(event.target.value)} />
              <div className={styles.pasteActions}>
                <button
                  className="btn btn-sm btn-soft"
                  type="button"
                  disabled={loading}
                  onClick={() => {
                    try {
                      accept(parseWardTable(text));
                    } catch (failure) {
                      setError((failure as Error).message);
                    }
                  }}
                >
                  读取表格文字
                </button>
              </div>
            </div>
          ) : null}

          {loading ? (
            <p className={styles.statusNote} role="status">
              {provider === "codex" ? "Codex 正在识别图片…" : "正在本机识别图片…"}
            </p>
          ) : null}

          {error ? (
            <div className={`field-error ${styles.errorBar}`} role="alert">
              <span>{error}</span>
              {file && !loading ? (
                <button className="btn btn-sm btn-line" type="button" onClick={() => void recognize(file)}>
                  本机重新识别
                </button>
              ) : null}
            </div>
          ) : null}

          {hasSplit ? (
            <div className={styles.importSplit}>
              <div className={styles.sourcePane}>{sourceImage}</div>
              <div className={styles.tablePane}>{tableContent}</div>
            </div>
          ) : (
            <>
              {sourceImage}
              {tableContent ? <div className={styles.tablePane}>{tableContent}</div> : null}
            </>
          )}
        </div>

        <footer className={`form-actions ${styles.importFooter}`}>
          <button className="btn btn-sm btn-ghost" type="button" onClick={close}>取消</button>
          <button
            className="btn btn-sm btn-primary"
            type="button"
            disabled={loading || !selected}
            onClick={() => {
              try {
                onSave(date, selectedWardInputs(date, rows));
              } catch (failure) {
                setError((failure as Error).message);
              }
            }}
          >
            保存选中的 {selected} 位
          </button>
        </footer>
      </section>
    </div>
    </DialogPortal>
  );
}
