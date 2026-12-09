import { forwardRef, type HTMLAttributes } from "react";

import { cx } from "../utils/cx";

export type VisuallyHiddenProps = HTMLAttributes<HTMLSpanElement>;

export const VisuallyHidden = forwardRef<
  HTMLSpanElement,
  VisuallyHiddenProps
>(function VisuallyHidden({ className, ...props }, ref) {
  return (
    <span
      ref={ref}
      className={cx("ow-visually-hidden", className)}
      {...props}
    />
  );
});
