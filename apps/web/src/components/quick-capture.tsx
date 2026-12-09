"use client";

import { inboxItemKindLabels, type InboxItemKind } from "@ophth-workbench/shared";
import { Inbox, X } from "lucide-react";
import { useCallback, useRef, useState } from "react";

import { KindIcon, inboxKindStyles } from "@/app/inbox/inbox-view";
import { useActionToast } from "@/components/spectrum/toasts";
import { useDialog } from "@/lib/use-dialog";
import { useWorkbench } from "@/lib/workbench-store";

const captureKinds: readonly { value: InboxItemKind; placeholder: string }[] = [
  { value: "todo", placeholder: "例如：复核 OCTA 排除样本" },
  { value: "paper-idea", placeholder: "记录研究问题或一个可验证的假设" },
  { value: "clinical-question", placeholder: "记录一个待查问题" },
  { value: "literature-id", placeholder: "粘贴 DOI、PMID 或文献题名" },
];

type QuickCaptureProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

/** 全局快速记录（按 C 打开）：选类型、写一句，存进 Inbox 待整理。结果用提示条报告。 */
export function QuickCapture({ open, onOpenChange }: QuickCaptureProps) {
  const { addInboxItem, hydrated, persistenceStatus } = useWorkbench();
  const notify = useActionToast(persistenceStatus);
  const dialogRef = useRef<HTMLElement>(null);
  const [kind, setKind] = useState<InboxItemKind>("todo");
  const [content, setContent] = useState("");
  const [error, setError] = useState("");
  const close = useCallback(() => {
    onOpenChange(false);
    setError("");
  }, [onOpenChange]);

  useDialog(open, dialogRef, close);

  if (!open) return null;

  const placeholder = captureKinds.find((item) => item.value === kind)?.placeholder ?? "写下要整理的内容";

  return (
    <div className="dialog-backdrop" role="presentation" onMouseDown={close}>
      <section
        ref={dialogRef}
        className="dialog m-inbox"
        role="dialog"
        aria-modal="true"
        aria-labelledby="capture-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="dialog-header">
          <div><h2 id="capture-title">快速记录</h2></div>
          <button className="ibtn" type="button" onClick={close} aria-label="关闭快速记录">
            <X className="i" aria-hidden="true" />
          </button>
        </div>
        <form
          className="dialog-body"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            if (!hydrated) return;
            if (!content.trim()) {
              setError("请先写下一条值得保留的内容。");
              return;
            }
            try {
              addInboxItem(kind, content);
            } catch {
              setError("未能保存，请检查内容后重试。");
              return;
            }
            setContent("");
            setError("");
            notify({ message: "已保存到 Inbox", claimsSaved: true });
            close();
          }}
        >
          <div className="qtypes" role="radiogroup" aria-label="记录类型">
            {captureKinds.map((item) => (
              <label key={item.value} className={inboxKindStyles[item.value].module}>
                <input
                  className="vh"
                  type="radio"
                  name="quick-capture-kind"
                  value={item.value}
                  checked={kind === item.value}
                  onChange={() => {
                    setKind(item.value);
                    setError("");
                  }}
                />
                <span className="mchip"><KindIcon kind={item.value} /></span>{inboxItemKindLabels[item.value]}
              </label>
            ))}
          </div>
          <div className="field">
            <label htmlFor="quick-capture-content">内容</label>
            <textarea
              data-autofocus
              id="quick-capture-content"
              className="textarea"
              value={content}
              onChange={(event) => {
                setContent(event.target.value);
                if (error) setError("");
              }}
              placeholder={placeholder}
              aria-describedby={error ? "quick-capture-error" : undefined}
              aria-invalid={Boolean(error)}
            />
            {error ? (
              <p id="quick-capture-error" className="field-error" role="alert">
                {error}
              </p>
            ) : null}
          </div>
          <div className="form-actions">
            <button className="btn btn-sm btn-ghost" type="button" onClick={close}>
              取消
            </button>
            <button className="btn btn-sm btn-primary" type="submit" disabled={!hydrated}>
              <Inbox className="i" aria-hidden="true" />保存到 Inbox
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
