import {
  createElement,
  type HTMLAttributes,
  type ReactNode,
} from "react";

import { cx } from "../utils/cx";

export interface SectionHeaderProps
  extends Omit<HTMLAttributes<HTMLElement>, "title"> {
  title: ReactNode;
  description?: ReactNode;
  eyebrow?: ReactNode;
  actions?: ReactNode;
  headingLevel?: 1 | 2 | 3 | 4;
  titleId?: string;
}

export function SectionHeader({
  actions,
  className,
  description,
  eyebrow,
  headingLevel = 2,
  title,
  titleId,
  ...props
}: SectionHeaderProps) {
  const heading = createElement(
    `h${headingLevel}`,
    { className: "ow-section-header__title", id: titleId },
    title,
  );

  return (
    <header className={cx("ow-section-header", className)} {...props}>
      <div className="ow-section-header__copy">
        {eyebrow ? (
          <div className="ow-section-header__eyebrow">{eyebrow}</div>
        ) : null}
        {heading}
        {description ? (
          <div className="ow-section-header__description">{description}</div>
        ) : null}
      </div>
      {actions ? (
        <div className="ow-section-header__actions">{actions}</div>
      ) : null}
    </header>
  );
}
