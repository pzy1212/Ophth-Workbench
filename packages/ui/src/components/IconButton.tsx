import {
  forwardRef,
  type ButtonHTMLAttributes,
  type ReactNode,
} from "react";

import { cx } from "../utils/cx";
import { VisuallyHidden } from "./VisuallyHidden";

export type IconButtonVariant = "ghost" | "secondary" | "danger";
export type IconButtonSize = "sm" | "md" | "lg";

export interface IconButtonProps
  extends Omit<
    ButtonHTMLAttributes<HTMLButtonElement>,
    "aria-label" | "children"
  > {
  icon: ReactNode;
  label: string;
  variant?: IconButtonVariant;
  size?: IconButtonSize;
}

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(
  function IconButton(
    {
      className,
      icon,
      label,
      size = "md",
      title,
      type = "button",
      variant = "ghost",
      ...props
    },
    ref,
  ) {
    return (
      <button
        ref={ref}
        type={type}
        className={cx(
          "ow-icon-button",
          `ow-icon-button--${variant}`,
          `ow-icon-button--${size}`,
          className,
        )}
        title={title ?? label}
        {...props}
      >
        <span className="ow-icon-button__icon" aria-hidden="true">
          {icon}
        </span>
        <VisuallyHidden>{label}</VisuallyHidden>
      </button>
    );
  },
);
