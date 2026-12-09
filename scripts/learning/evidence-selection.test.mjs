import assert from "node:assert/strict";
import { test } from "node:test";
import { buildEvidenceSelectionIndex, EvidenceSelectionError, materializeEvidenceSelection } from "./evidence-selection.mjs";

test("paragraph selection copies all scientific text without loss and rejects unsafe or unknown selections", () => {
  const scientific = "Synthetic assay: 6.25 × 10^4 copies/mL (10⁴). Synthetic dose: 2 mg·kg^−1·day^−1; H_2O and O₂. The symbol 𝑥 is unchanged.";
  const long = ["Synthetic pretreatment findings: ", "Synthetic treatment findings: ", "Synthetic follow-up findings: "]
    .map((prefix) => prefix + "reported observation ".repeat(38) + "without an inferred dose. ").join("");
  const unsplittable = "A single synthetic sentence " + "without punctuation ".repeat(100);
  const texts = [scientific, long, long, long, unsplittable, long];
  const input = { sources: [{ metadata: { id: "pmcid:PMC900000001" }, sections: texts.map((text, i) => ({
    id: `PMC900000001:section-${i + 1}`, title: "Synthetic fixture", text,
    locator: i === 5 ? "jats:/article/body[1]/table-wrap[1]" : `jats:/article/body[1]/p[${i + 1}]`,
  })) }] };
  const original = JSON.stringify(input);
  const index = buildEvidenceSelectionIndex(input);
  const paragraphs = index.sources[0].sections;
  assert.equal(JSON.stringify(input), original, "index must not change cache input");
  assert.deepEqual(paragraphs.map(({ text }) => text), texts, "prompt retains all source text including unavailable paragraphs");
  assert.equal(paragraphs[1].pieceCount, 3);
  const select = (refs) => materializeEvidenceSelection({ topicKey: "synthetic-topic", sections: [{ key: "treatment", refs }] }, index, ["treatment"]);
  const result = select([paragraphs[0].ref, paragraphs[1].ref]);
  assert.equal(result.sections[0].findings[0].quote, scientific);
  const pieces = result.sections[0].findings.slice(1);
  assert.equal(pieces.map(({ quote }) => quote).join(""), long, "all consecutive pieces of a selected paragraph are returned together");
  assert.ok(pieces.every(({ quote, sourceId, locator }) => quote.length <= 1600 && sourceId === input.sources[0].metadata.id && locator === input.sources[0].sections[1].id));
  assert.deepEqual(select(null).sections[0], { key: "treatment", findings: null });
  assert.ok(paragraphs.slice(4).every(({ selectable, pieceCount }) => selectable === false && pieceCount === null));
  const rejects = (refs, reason) => assert.throws(() => select(refs), (error) => error instanceof EvidenceSelectionError && error.code === "provider_evidence_invalid" && error.reason === reason);
  rejects(["unknown-ref"], "selection_ref_unknown");
  rejects([paragraphs[4].ref], "selection_ref_unselectable");
  rejects([paragraphs[5].ref], "selection_ref_unselectable");
  rejects([paragraphs[1].ref, paragraphs[2].ref, paragraphs[3].ref], "selection_findings_limit");
  rejects([paragraphs[0].ref, paragraphs[0].ref], "selection_ref_duplicate");
  assert.throws(() => materializeEvidenceSelection({ topicKey: "synthetic-topic", sections: [{ key: "wrong-section", refs: null }] }, index, ["treatment"]), { code: "provider_output_invalid", reason: "selection_section_invalid" });
});
