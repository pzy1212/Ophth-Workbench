import {
  forwardRef,
  type ButtonHTMLAttributes,
  type ReactNode,
} from "react";

import { cx } from "../utils/cx";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
export type ButtonSize = "sm" | "md" | "lg";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  isLoading?: boolean;
  loadingLabel?: string;
  leadingIcon?: ReactNode;
  trailingIcon?: ReactNode;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    children,
    "aria-label": ariaLabel,
    "aria-busy": ariaBusy,
    className,
    disabled,
    isLoading = false,
    leadingIcon,
    loadingLabel = "处理中",
    size = "md",
    trailingIcon,
    type = "button",
    variant = "primary",
    ...props
  },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      className={cx(
        "ow-button",
        `ow-button--${variant}`,
        `ow-button--${size}`,
        isLoading && "ow-button--loading",
        className,
      )}
      disabled={disabled || isLoading}
      {...props}
      aria-busy={isLoading || ariaBusy || undefined}
      aria-label={isLoading ? loadingLabel : ariaLabel}
    >
      <span className="ow-button__content">
        {leadingIcon ? (
          <span className="ow-button__icon" aria-hidden="true">
            {leadingIcon}
          </span>
        ) : null}
        <span>{children}</span>
        {trailingIcon ? (
          <span className="ow-button__icon" aria-hidden="true">
            {trailingIcon}
          </span>
        ) : null}
      </span>
      {isLoading ? (
        <span className="ow-button__spinner" aria-hidden="true" />
      ) : null}
    </button>
  );
});
