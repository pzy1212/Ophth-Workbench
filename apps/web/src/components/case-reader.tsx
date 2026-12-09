"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";

import { DailyLearningDetail } from "@/components/daily-learning-detail";
import { dailyLearningHref } from "@/components/daily-learning-library";
import { useDailyLearning } from "@/components/daily-learning-provider";
import { CaseMark } from "@/components/navigation-icons";
import { PersonalEntryDetail } from "@/components/personal-entry-detail";
import { personalEntryHref } from "@/components/personal-library";
import { getLocalIsoDate } from "@/lib/format";
import { useReaderResizeAnchor } from "@/lib/use-reader-resize-anchor";
import { useWorkbenchDate } from "@/lib/use-workbench-date";
import { useWorkbench } from "@/lib/workbench-store";

import styles from "./case-reader.module.css";

function CaseList({ currentHref }: { currentHref: string }) {
  const { entries } = useDailyLearning();
  const { personalEntries } = useWorkbench();
  const today = useWorkbenchDate();
  const nav = useRef<HTMLElement>(null);
  const cases = [
    ...entries.filter((item) => item.kind === "case" && today && item.date <= today).map((item) => ({
      href: dailyLearningHref(item), title: item.title, date: item.date, source: "每日病例",
    })),
    ...personalEntries.filter((item) => item.kind === "case").map((item) => ({
      href: personalEntryHref(item), title: item.title, date: getLocalIsoDate(new Date(item.updatedAt)), source: "我的材料",
    })),
  ].sort((a, b) => b.date.localeCompare(a.date) || a.href.localeCompare(b.href));
  const hasCurrent = cases.some((item) => item.href === currentHref);

  useEffect(() => {
    const list = nav.current;
    const current = list?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!list || !current) return;
    // Scroll only the case list. Revealing it on unfold must not scroll the article.
    const reveal = () => {
      if (!list.clientHeight) return;
      const bounds = list.getBoundingClientRect();
      const item = current.getBoundingClientRect();
      if (item.top < bounds.top) list.scrollTop += item.top - bounds.top;
      else if (item.bottom > bounds.bottom) list.scrollTop += item.bottom - bounds.bottom;
    };
    reveal();
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(reveal) : null;
    observer?.observe(list);
    return () => observer?.disconnect();
  }, [currentHref, hasCurrent]);

  if (!cases.length) return null;
  return (
    <nav className={styles.list} aria-label="病例列表" ref={nav}>
      <h2><CaseMark className="g" aria-hidden="true" />病例列表</h2>
      <ul>
        {cases.map((item) => (
          <li key={item.href}>
            <Link href={item.href} prefetch={false} aria-current={item.href === currentHref ? "page" : undefined} aria-label={item.title}>
              <span>{item.title}</span>
              <small>{item.source} · <time dateTime={item.date}>{item.date}</time></small>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export function CaseReader({ contentId, personal = false }: { contentId: string; personal?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const entry = { kind: "case" as const, id: contentId };
  const href = personal ? personalEntryHref(entry) : dailyLearningHref(entry);
  useReaderResizeAnchor(ref, href);
  return (
    <div className={`page m-case ${styles.frame}`}>
      <div className={styles.layout}>
        <CaseList currentHref={href} />
        <div className={styles.reader} ref={ref}>
          {personal
            ? <PersonalEntryDetail key={href} kind="case" contentId={contentId} />
            : <DailyLearningDetail key={href} kind="case" contentId={contentId} />}
        </div>
      </div>
    </div>
  );
}
