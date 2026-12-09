import type { DailyLearningEntry, DailyLearningFigure } from "@ophth-workbench/shared";

export type LearningFigurePlacement = { sectionKey: string; itemIndex: number | null; figures: DailyLearningFigure[] };

function normalized(text: string) {
  return text.normalize("NFKC").toLowerCase().replace(/\s+/gu, " ").trim();
}

function figureReferences(text: string) {
  return Array.from(text.matchAll(/(?:\b(?:(supplementary|supplemental|suppl\.?) )?fig(?:ure)?s?\.?|(补充|附)?图) *(s?\d+)([a-z])?/g), ([, supplement, chineseSupplement, number, panel]) => ({
    number: supplement || chineseSupplement ? `s${number!.replace(/^s/, "")}` : number!,
    panel,
  }));
}

/** Pair explicit references with their cited source. Unlinked images carry only their own captions. */
export function learningFigurePlacements(entry: DailyLearningEntry): LearningFigurePlacement[] {
  const evidenceById = new Map(entry.evidence.map((evidence) => [evidence.id, evidence]));
  const labels = entry.figures.flatMap((figure) => {
    if (!figure.figureNumber) return [];
    const label = normalized(figure.figureNumber);
    const reference = figureReferences(label)[0];
    const key = reference ? `${reference.number}${reference.panel ?? ""}` : label;
    return [{ figure, label, reference, key }];
  });
  const placements: LearningFigurePlacement[] = [];
  for (const section of entry.sections) {
    if (section.key === "vocabulary" || (entry.kind === "lesson" && section.key !== "imaging")) continue;
    section.items.forEach((item, itemIndex) => {
      const evidence = item.evidenceIds.map((id) => evidenceById.get(id));
      const sourceIds = new Set(evidence.map((ref) => ref?.sourceId));
      const text = normalized(item.text);
      const references = figureReferences(text);
      const candidates = labels.filter(({ figure, label, reference }) => sourceIds.has(figure.sourceId) && (reference
        ? references.some(({ number, panel }) => number === reference.number && (!reference.panel || reference.panel === panel))
        : text.includes(label)));
      const citesCaption = (figure: DailyLearningFigure) => evidence.some((ref) => ref?.sourceId === figure.sourceId &&
        ref.locator.endsWith("/caption[1]") && normalized(figure.caption).includes(normalized(ref.quote)));
      const matches = candidates.filter(({ figure, key }) => {
        const withSameLabel = candidates.filter((candidate) => candidate.key === key);
        return withSameLabel.length === 1 || (citesCaption(figure) && withSameLabel.filter((candidate) => citesCaption(candidate.figure)).length === 1);
      }).map(({ figure }) => figure);
      if (matches.length) placements.push({ sectionKey: section.key, itemIndex, figures: matches });
    });
  }
  const placed = new Set(placements.flatMap((item) => item.figures.map((figure) => figure.id)));
  const originals = placements.some((item) => item.sectionKey === "imaging")
    ? entry.figures.filter((figure) => !placed.has(figure.id))
    : entry.figures;
  if (originals.length) placements.push({ sectionKey: "imaging", itemIndex: null, figures: originals });
  return placements;
}

export const learningFigureAnchor = (kind: DailyLearningEntry["kind"], placement: LearningFigurePlacement, figureId: string) =>
  `${kind}-figure-${placement.sectionKey}-${placement.itemIndex ?? "originals"}-${figureId}`;
