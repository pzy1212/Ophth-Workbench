import type { HTMLAttributes, ReactNode } from "react";

import { cx } from "../utils/cx";

export interface MetricProps extends HTMLAttributes<HTMLDListElement> {
  label: ReactNode;
  value: ReactNode;
  unit?: ReactNode;
  supportingText?: ReactNode;
  emphasis?: "default" | "accent";
}

export function Metric({
  className,
  emphasis = "default",
  label,
  supportingText,
  unit,
  value,
  ...props
}: MetricProps) {
  return (
    <dl
      className={cx("ow-metric", `ow-metric--${emphasis}`, className)}
      {...props}
    >
      <dt className="ow-metric__label">{label}</dt>
      <dd className="ow-metric__reading">
        <span className="ow-metric__value">{value}</span>
        {unit ? <span className="ow-metric__unit">{unit}</span> : null}
      </dd>
      {supportingText ? (
        <dd className="ow-metric__supporting">{supportingText}</dd>
      ) : null}
    </dl>
  );
}
