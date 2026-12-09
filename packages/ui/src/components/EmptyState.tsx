import {
  createElement,
  useId,
  type HTMLAttributes,
  type ReactNode,
} from "react";

import { cx } from "../utils/cx";

export interface EmptyStateProps
  extends Omit<HTMLAttributes<HTMLElement>, "title"> {
  title: ReactNode;
  description?: ReactNode;
  icon?: ReactNode;
  actions?: ReactNode;
  headingLevel?: 2 | 3 | 4;
  density?: "default" | "compact";
}

export function EmptyState({
  actions,
  className,
  density = "default",
  description,
  headingLevel = 3,
  icon,
  id,
  title,
  ...props
}: EmptyStateProps) {
  const generatedId = useId().replaceAll(":", "");
  const titleId = `${id ?? `ow-empty-state-${generatedId}`}-title`;
  const heading = createElement(
    `h${headingLevel}`,
    { className: "ow-empty-state__title", id: titleId },
    title,
  );

  return (
    <section
      id={id}
      className={cx(
        "ow-empty-state",
        `ow-empty-state--${density}`,
        className,
      )}
      aria-labelledby={titleId}
      {...props}
    >
      {icon ? (
        <div className="ow-empty-state__icon" aria-hidden="true">
          {icon}
        </div>
      ) : null}
      <div className="ow-empty-state__content">
        {heading}
        {description ? (
          <div className="ow-empty-state__description">{description}</div>
        ) : null}
      </div>
      {actions ? <div className="ow-empty-state__actions">{actions}</div> : null}
    </section>
  );
}
