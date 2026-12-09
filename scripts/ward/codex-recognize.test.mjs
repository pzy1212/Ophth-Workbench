import test from "node:test";
import assert from "node:assert/strict";
import { imageExtension, recognizeWithCodex, wardPrompt } from "./codex-recognize.mjs";

const image = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
test("transcribes only the selected image with sol 6.1 and no workspace context", async () => {
  const expected = { date: "2026-10-29", rows: [{ patientName: "模拟患者甲", primaryDiagnosis: "合成诊断", supervisingProfessor: "模拟教授甲" }] };
  let called = 0;
  const result = await recognizeWithCodex(image, { runner: async (request) => {
    called++;
    assert.equal(request.model, "gpt-6.1-sol");
    assert.equal(request.image.bytes, image);
    assert.equal(request.image.extension, "png");
    assert.equal(request.stage, "ward");
    assert.deepEqual(Object.keys(request.schema.properties), ["date", "rows"]);
    assert.deepEqual(Object.keys(request.schema.properties.rows.items.properties), ["patientName", "primaryDiagnosis", "supervisingProfessor"]);
    assert.ok(wardPrompt.includes("管床 is a different column"));
    assert.ok(!request.prompt.includes("模拟患者"));
    assert.ok(!("sources" in request) && !("workspace" in request));
    return { value: expected, usage: { outputTokens: 10 } };
  } });
  assert.equal(called, 1); assert.deepEqual(result, expected);
});
test("does not invoke Codex for a non-image payload", async () => {
  assert.throws(() => imageExtension(Buffer.from("synthetic text")), /invalid_image/);
  await assert.rejects(recognizeWithCodex(Buffer.from("synthetic"), { runner: () => assert.fail("must not call") }), /invalid_image/);
});
