const MAX_QUOTE_CHARS = 1600;
const MAX_FINDINGS = 8;
const sentenceSegmenter = new Intl.Segmenter("en", { granularity: "sentence" });
const object = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const exactKeys = (value, keys) => object(value) && Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));

export class EvidenceSelectionError extends Error {
  constructor(code, reason, sectionKey = null, findingIndex = null) {
    super(code);
    this.name = "EvidenceSelectionError";
    this.code = code;
    // Only fixed diagnostics and caller-owned template keys; never source text.
    this.reason = reason;
    this.sectionKey = sectionKey;
    this.findingIndex = findingIndex;
  }
}

function fail(reason, sectionKey = null, findingIndex = null, code = "provider_evidence_invalid") {
  throw new EvidenceSelectionError(code, reason, sectionKey, findingIndex);
}

function paragraphPieces(section) {
  if (section.text.length <= MAX_QUOTE_CHARS) return [section.text];
  // A long table/formula cannot be split on prose punctuation while preserving
  // its headers, units and footnotes. Keep all its text visible but unselectable.
  if (/\/(?:table-wrap|disp-formula)(?:\[|\/|$)/.test(section.locator)) return null;
  const pieces = [];
  let pending = "";
  for (const { segment } of sentenceSegmenter.segment(section.text)) {
    // Never cut a single sentence at a character count or token boundary.
    if (segment.length > MAX_QUOTE_CHARS) return null;
    if (pending.length + segment.length > MAX_QUOTE_CHARS) {
      pieces.push(pending);
      pending = "";
    }
    pending += segment;
  }
  if (pending) pieces.push(pending);
  return pieces;
}

/** Build a transport-only index; prepared input and its cache digest stay intact. */
export function buildEvidenceSelectionIndex(input) {
  if (!object(input) || !Array.isArray(input.sources)) fail("selection_input_invalid", null, null, "provider_output_invalid");
  const references = new Map();
  let nextRef = 1;
  const sources = input.sources.map((source) => {
    if (!object(source.metadata) || typeof source.metadata.id !== "string" || !Array.isArray(source.sections)) {
      fail("selection_input_invalid", null, null, "provider_output_invalid");
    }
    return { ...source, sections: source.sections.map((section) => {
      if (!object(section) || typeof section.id !== "string" || typeof section.locator !== "string" || typeof section.text !== "string" || !section.text.trim()) {
        fail("selection_input_invalid", null, null, "provider_output_invalid");
      }
      const ref = `r${String(nextRef++).padStart(5, "0")}`;
      const pieces = paragraphPieces(section);
      const pieceCount = pieces?.length ?? null;
      const selectable = pieces !== null && pieceCount > 0 && pieceCount <= MAX_FINDINGS;
      references.set(ref, { sourceId: source.metadata.id, locator: section.id, pieces, selectable });
      // Never replace the source text with a summary, clipped excerpt or window.
      return { ...section, ref, pieceCount, selectable };
    }) };
  });
  return { sources, references };
}

/** Expand each selected paragraph in full into the existing extraction contract. */
export function materializeEvidenceSelection(selection, index, expectedKeys) {
  if (!exactKeys(selection, ["topicKey", "sections"]) || typeof selection.topicKey !== "string" ||
    !Array.isArray(selection.sections) || !Array.isArray(expectedKeys) || selection.sections.length !== expectedKeys.length ||
    !(index?.references instanceof Map)) fail("selection_shape_invalid", null, null, "provider_output_invalid");
  const sections = selection.sections.map((section, sectionIndex) => {
    const sectionKey = expectedKeys[sectionIndex];
    if (!exactKeys(section, ["key", "refs"]) || section.key !== sectionKey) fail("selection_section_invalid", sectionKey, null, "provider_output_invalid");
    if (section.refs === null) return { key: sectionKey, findings: null };
    if (!Array.isArray(section.refs) || section.refs.length < 1 || section.refs.length > MAX_FINDINGS) fail("selection_refs_invalid", sectionKey);
    const selected = new Set();
    const findings = [];
    section.refs.forEach((ref, findingIndex) => {
      if (typeof ref !== "string" || !index.references.has(ref)) fail("selection_ref_unknown", sectionKey, findingIndex);
      if (selected.has(ref)) fail("selection_ref_duplicate", sectionKey, findingIndex);
      selected.add(ref);
      const paragraph = index.references.get(ref);
      if (!paragraph.selectable) fail("selection_ref_unselectable", sectionKey, findingIndex);
      if (findings.length + paragraph.pieces.length > MAX_FINDINGS) fail("selection_findings_limit", sectionKey, findingIndex);
      for (const quote of paragraph.pieces) findings.push({ sourceId: paragraph.sourceId, locator: paragraph.locator, quote });
    });
    return { key: sectionKey, findings };
  });
  return { topicKey: selection.topicKey, sections };
}
