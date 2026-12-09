import { Fragment, type ReactNode } from "react";

type Item = { text: string; evidenceIds?: readonly string[] };
function ContentText({ text }: { text: string }) {
  return text.split("\n").map((line, index) => {
    const heading = /^([^：]{1,32})：(.*)$/.exec(line);
    return <Fragment key={index}>{index ? <br /> : null}{heading ? <><strong>{heading[1]}：</strong>{heading[2]}</> : line}</Fragment>;
  });
}

/** 每日文献的段落：诊断路径、鉴别、治疗等按条目排成列表，其余是正文段落。 */
export function DailyLearningContent({ sectionKey, items, lesson, citations, afterItem }: { sectionKey: string; items: readonly Item[]; lesson?: boolean; citations?: (ids: readonly string[]) => ReactNode; afterItem?: (index: number) => ReactNode }) {
  const visible = items.map((item, index) => ({ item, index })).filter(({ item }) => !lesson || item.text !== "原文未报告");
  const content = (item: Item) => {
    // Older lessons sometimes include a list marker in the prose. Preserve decimal measurements.
    const text = lesson && sectionKey === "diagnosis"
      ? item.text.replace(/^\s*(?:\d{1,2}[.．](?![\d０-９])|\d{1,2}[、)）]|[（(]\d{1,2}[)）])\s*/u, "")
      : item.text;
    return <><ContentText text={text} />{citations?.(item.evidenceIds ?? [])}</>;
  };
  if (["diagnosis", "diagnostic-timeline", "differential", "treatment"].includes(sectionKey)) {
    const List = sectionKey === "diagnosis" || sectionKey === "diagnostic-timeline" ? "ol" : "ul";
    return <List className="prose-list">{visible.map(({ item, index }) => <li key={index}>{content(item)}{afterItem?.(index)}</li>)}</List>;
  }
  return <>{visible.map(({ item, index }) => <Fragment key={index}><p className="prose">{content(item)}</p>{afterItem?.(index)}</Fragment>)}</>;
}
