"use client";

import { Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useMemo, useRef, useState, type ComponentType, type KeyboardEvent } from "react";

import { useDialog } from "@/lib/use-dialog";
import type { NavigationIconProps } from "@/components/navigation-icons";

type NavigationItem = {
  readonly href: string;
  readonly label: string;
  readonly localizedLabel: string;
  readonly icon: ComponentType<NavigationIconProps>;
  /** 模块色素类名（.m-*），图标底色随模块。 */
  readonly module?: string;
};

type CommandPaletteProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  navigation: readonly NavigationItem[];
};

export function CommandPalette({ open, onOpenChange, navigation }: CommandPaletteProps) {
  const router = useRouter();
  const dialogRef = useRef<HTMLElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);

  if (!open && (query !== "" || activeIndex !== 0)) {
    setQuery("");
    setActiveIndex(0);
  }

  const close = useCallback(() => {
    onOpenChange(false);
    setQuery("");
    setActiveIndex(0);
  }, [onOpenChange]);

  useDialog(open, dialogRef, close);

  const normalizedQuery = query.trim().toLocaleLowerCase("zh-CN");
  const matches = useMemo(
    () =>
      navigation.filter(
        ({ label, localizedLabel }) =>
          !normalizedQuery ||
          label.toLocaleLowerCase("zh-CN").includes(normalizedQuery) ||
          localizedLabel.toLocaleLowerCase("zh-CN").includes(normalizedQuery),
      ),
    [navigation, normalizedQuery],
  );

  if (!open) return null;

  const currentIndex = matches.length > 0 ? Math.min(activeIndex, matches.length - 1) : 0;

  const goTo = (href: string) => {
    close();
    router.push(href);
  };

  const moveActive = (delta: 1 | -1, focusItem: boolean) => {
    if (matches.length === 0) return;
    const next = (currentIndex + delta + matches.length) % matches.length;
    setActiveIndex(next);
    const target = itemRefs.current[next];
    target?.scrollIntoView?.({ block: "nearest" });
    if (focusItem) target?.focus();
  };

  const handleInputKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      moveActive(1, false);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      moveActive(-1, false);
    } else if (event.key === "Enter") {
      const target = matches[currentIndex];
      if (!target) return;
      event.preventDefault();
      goTo(target.href);
    }
  };

  const handleItemKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      moveActive(1, true);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      moveActive(-1, true);
    }
  };

  return (
    <div className="dialog-backdrop" role="presentation" onMouseDown={close}>
      <section
        ref={dialogRef}
        className="dialog command-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="command-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <h2 id="command-title" className="visually-hidden">
          全局搜索与命令
        </h2>
        <div className="command-input-wrap">
          <Search size={18} className="muted" aria-hidden="true" />
          <input
            data-autofocus
            className="command-input"
            type="search"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={handleInputKeyDown}
            placeholder="输入页面名称，例如 Ward 或项目"
            aria-label="搜索页面"
          />
          <kbd>ESC</kbd>
        </div>
        <div className="command-results">
          {matches.length > 0 ? (
            <>
              <p className="command-group-label">页面</p>
              <ul>
                {matches.map(({ href, label, localizedLabel, icon: Icon, module }, index) => (
                  <li key={href}>
                    {/* eslint-disable-next-line jsx-a11y/role-supports-aria-props -- keep native button role while matching .command-item[aria-selected="true"] */}
                    <button
                      ref={(node) => { itemRefs.current[index] = node; }}
                      className={`command-item${module ? ` ${module}` : ""}`}
                      type="button"
                      aria-selected={index === currentIndex}
                      onMouseEnter={() => setActiveIndex(index)}
                      onFocus={() => setActiveIndex(index)}
                      onKeyDown={handleItemKeyDown}
                      onClick={() => goTo(href)}
                    >
                      <span className="command-item-icon">
                        <Icon size={16} aria-hidden="true" />
                      </span>
                      <span>{label}</span>
                      <small>{localizedLabel}</small>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <div className="command-empty">
              <p>没有匹配的页面</p>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
