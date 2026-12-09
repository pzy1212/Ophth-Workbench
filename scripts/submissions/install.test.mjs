import assert from "node:assert/strict";
import { test } from "node:test";
import { submissionUnit } from "./install.mjs";

test("service isolates browser files and quotes paths for a private user service", () => {
  const unit = submissionUnit({ node: "/opt/Node 22/node", envFile: "/private/100% user/workbench.env", executablePath: "/usr/bin:/opt/Node 22", tempDir: "/private/browser temp" });
  assert.ok(unit.includes('ExecStart="/opt/Node 22/node"'));
  assert.ok(unit.includes('"/private/100%% user/workbench.env"'));
  for (const key of ["TMPDIR", "TMP", "TEMP"]) assert.ok(unit.includes(`"${key}=/private/browser temp"`));
  assert.match(unit, /UMask=0077/);
  assert.match(unit, /Restart=on-failure/);
  assert.ok(!unit.includes("0.0.0.0"));
});
