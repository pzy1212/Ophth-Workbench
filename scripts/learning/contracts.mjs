// Some Linux Node.js 22 builds omit the optional TypeScript runtime. Compile the
// shared, checked-in boundary validator with the repository's pinned compiler.
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";

const require = createRequire(new URL("../../packages/shared/package.json", import.meta.url));
const ts = require("typescript");
const source = await readFile(new URL("../../packages/shared/src/daily-learning.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, {
  fileName: "daily-learning.ts",
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, isolatedModules: true },
  reportDiagnostics: true,
});
if (compiled.diagnostics?.some((item) => item.category === ts.DiagnosticCategory.Error)) throw new Error("learning_contract_compile_failed");
const contract = await import(`data:text/javascript;base64,${Buffer.from(compiled.outputText).toString("base64")}`);
export const { isDailyLearningEntry, isDailyLearningSummary, isDailyLearningId, isDailyRunStatus, isDailyRunStalled, isDailyLearningResponse, learningScheduleForDate } = contract;
