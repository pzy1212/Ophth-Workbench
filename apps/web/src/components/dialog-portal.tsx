"use client";

import type { ReactNode } from "react";
import { createPortal } from "react-dom";

/** 将模态对话框挂到 document.body，避免被首页详情面板（.dpanel）的堆叠上下文和圆角裁切困住。 */
export function DialogPortal({ children }: { children: ReactNode }) {
  if (typeof document === "undefined") return <>{children}</>;
  return createPortal(children, document.body);
}
