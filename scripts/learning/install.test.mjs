import assert from "node:assert/strict";
import test from "node:test";
import { learningUnits } from "./install.mjs";

test("daily service pins Shanghai time, bounds same-day catch-up, quotes paths, and limits duration", () => {
  const units = learningUnits({ node: "/tmp/node", envFile: "/tmp/private data/workbench.env", executablePath: "/usr/bin:/tmp/a%b" });
  assert.match(units["workbench-learning.timer"], /07:00:00 Asia\/Shanghai/);
  assert.match(units["workbench-learning.timer"], /09,12,18:00:00 Asia\/Shanghai/);
  assert.match(units["workbench-learning.timer"], /Persistent=true/);
  assert.match(units["workbench-learning.timer"], /AccuracySec=1s/);
  assert.match(units["workbench-learning.service"], /--env "\/tmp\/private data\/workbench.env"/);
  assert.match(units["workbench-learning.service"], /a%%b/);
  assert.match(units["workbench-learning.service"], /TimeoutStartSec=100min/);
  assert.doesNotMatch(units["workbench-learning.service"], /--experimental-strip-types/);
  assert.doesNotMatch(units["workbench-learning.service"], /^Restart=/m, "scheduled retries must not become an unbounded restart loop");
});
