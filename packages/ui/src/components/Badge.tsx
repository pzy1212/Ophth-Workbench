import type { HTMLAttributes, ReactNode } from "react";

import { cx } from "../utils/cx";

export type BadgeTone =
  | "neutral"
  | "accent"
  | "info"
  | "success"
  | "warning"
  | "danger";

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone;
  showDot?: boolean;
  leadingIcon?: ReactNode;
}

export function Badge({
  children,
  className,
  leadingIcon,
  showDot = false,
  tone = "neutral",
  ...props
}: BadgeProps) {
  return (
    <span
      className={cx("ow-badge", `ow-badge--${tone}`, className)}
      {...props}
    >
      {showDot ? <span className="ow-badge__dot" aria-hidden="true" /> : null}
      {leadingIcon ? (
        <span className="ow-badge__icon" aria-hidden="true">
          {leadingIcon}
        </span>
      ) : null}
      <span>{children}</span>
    </span>
  );
}
