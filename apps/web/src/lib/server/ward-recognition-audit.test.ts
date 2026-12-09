// @vitest-environment node
import { expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { wardRecognitionAudit } from "./ward-ocr";
it("records recognition metadata without the image, transcription, prompt, or patient fields", () => {
  const value = wardRecognitionAudit("codex", "success", 8);
  expect(Object.keys(value)).toEqual(["at", "event", "provider", "status", "rowCount"]);
  expect(value).toMatchObject({ event: "ward.recognize", provider: "codex", status: "success", rowCount: 8 });
  expect(JSON.stringify(value)).not.toMatch(/patientName|primaryDiagnosis|supervisingProfessor|data:image|prompt|auth/);
});
