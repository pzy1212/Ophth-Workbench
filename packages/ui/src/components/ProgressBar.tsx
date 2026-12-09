import type { HTMLAttributes, ReactNode } from "react";

import { cx } from "../utils/cx";

type ProgressBarAccessibleName =
  | {
      label: string;
      "aria-label"?: string;
    }
  | {
      label?: undefined;
      "aria-label": string;
    };

interface ProgressBarOwnProps {
  value: number;
  max?: number;
  valueLabel?: ReactNode;
  ariaValueText?: string;
  showValue?: boolean;
  size?: "sm" | "md";
  tone?: "accent" | "success" | "warning" | "danger";
}

export type ProgressBarProps = Omit<
  HTMLAttributes<HTMLDivElement>,
  | "aria-label"
  | "aria-valuemax"
  | "aria-valuemin"
  | "aria-valuenow"
  | "aria-valuetext"
  | "children"
  | "role"
> &
  ProgressBarAccessibleName &
  ProgressBarOwnProps;

export function ProgressBar({
  "aria-label": ariaLabel,
  ariaValueText,
  className,
  label,
  max = 100,
  showValue = true,
  size = "md",
  tone = "accent",
  value,
  valueLabel,
  ...props
}: ProgressBarProps) {
  const safeMax = Number.isFinite(max) && max > 0 ? max : 100;
  const finiteValue = Number.isFinite(value) ? value : 0;
  const safeValue = Math.min(Math.max(finiteValue, 0), safeMax);
  const percentage = (safeValue / safeMax) * 100;
  const displayedValue = valueLabel ?? `${Math.round(percentage)}%`;
  const accessibleLabel = ariaLabel ?? label;

  return (
    <div
      className={cx("ow-progress", className)}
      role="progressbar"
      aria-label={accessibleLabel}
      aria-valuemin={0}
      aria-valuemax={safeMax}
      aria-valuenow={safeValue}
      aria-valuetext={ariaValueText}
      {...props}
    >
      {label || showValue ? (
        <div className="ow-progress__meta">
          {label ? <span className="ow-progress__label">{label}</span> : <span />}
          {showValue ? (
            <span className="ow-progress__value">{displayedValue}</span>
          ) : null}
        </div>
      ) : null}
      <div
        className={cx(
          "ow-progress__track",
          `ow-progress__track--${size}`,
          `ow-progress__track--${tone}`,
        )}
        aria-hidden="true"
      >
        <span
          className="ow-progress__indicator"
          style={{ width: `${percentage}%` }}
        />
      </div>
    </div>
  );
}
