import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { isSubmissionDetailUrl, readTargetEntryPoints } from "./entrypoints.mjs";

const url = "https://submission.springernature.com/submission-details/11111111-2222-4333-8444-555555555555";
const natureUrl = "https://submission.nature.com/submission-details/11111111-2222-4333-8444-555555555555";
const target = { id: "synthetic-id", provider: "bmmb", title: "Synthetic title", manuscriptId: null };
const binding = { submissionId: target.id, provider: target.provider, title: target.title, manuscriptId: target.manuscriptId, url };
const scratch = process.env.TMPDIR;
if (!scratch || !path.isAbsolute(scratch)) throw new Error("Explicit task TMPDIR required");
async function fixture(content = { version: 1, bindings: [binding] }) {
  const root = await mkdtemp(path.join(scratch, "entrypoints-synthetic-"));
  await mkdir(path.join(root, "submissions"), { mode: 0o700 });
  const file = path.join(root, "submissions", "entrypoints.json");
  await writeFile(file, JSON.stringify(content), { mode: 0o600 });
  return { root, file };
}

test("detail links require an approved Snapp HTTPS host and UUID-only read path", () => {
  assert.equal(isSubmissionDetailUrl("bmmb", url), true);
  assert.equal(isSubmissionDetailUrl("bmmb", natureUrl), true);
  assert.equal(isSubmissionDetailUrl({ platform: "snapp" }, url), true);
  assert.equal(isSubmissionDetailUrl("iovs", url), false);
  for (const bad of [url.replace("https:", "http:"), url.replace(".com", ".com.evil.example"), url.replace("https://", "https://user:secret@"), url.replace(".com/", ".com:444/"), url + "?token=synthetic", url + "#fragment", url.replace("submission-details", "new-submission"), url.replace("11111111", "not-a-uuid")]) assert.equal(isSubmissionDetailUrl("bmmb", bad), false);
});

test("only an exactly bound target receives a private entry point", async () => {
  const { root } = await fixture();
  assert.equal((await readTargetEntryPoints(root, "bmmb", [target])).get(target.id), url);
  assert.equal((await readTargetEntryPoints(root, "iovs", [target])).size, 0);
  assert.equal((await readTargetEntryPoints(root, "bmmb", [])).size, 0);
  for (const changed of [{ title: "Other" }, { manuscriptId: "OTHER" }]) await assert.rejects(readTargetEntryPoints(root, "bmmb", [{ ...target, ...changed }]), /navigation_blocked/);
});

test("invalid, duplicate and non-private bindings fail closed without exposing URLs", async () => {
  for (const content of [{ version: 2, bindings: [binding] }, { version: 1, bindings: [binding, binding] }, { version: 1, bindings: [{ ...binding, url: url + "?token=synthetic" }] }]) {
    const { root } = await fixture(content);
    await assert.rejects(readTargetEntryPoints(root, "bmmb", [target]), { message: "navigation_blocked" });
  }
  const { root, file } = await fixture();
  await chmod(file, 0o644);
  await assert.rejects(readTargetEntryPoints(root, "bmmb", [target]), { message: "navigation_blocked" });
  const other = await mkdtemp(path.join(scratch, "entrypoints-synthetic-link-"));
  await mkdir(path.join(other, "submissions"));
  await symlink(file, path.join(other, "submissions", "entrypoints.json"));
  await assert.rejects(readTargetEntryPoints(other, "bmmb", [target]), { message: "navigation_blocked" });
});

test("an absent private mapping retains the normal provider flow", async () => {
  const root = await mkdtemp(path.join(scratch, "entrypoints-synthetic-missing-"));
  assert.equal((await readTargetEntryPoints(root, "bmmb", [target])).size, 0);
});

test("a user-saved link takes precedence for its exact target while other legacy bindings remain usable", async () => {
  const { root } = await fixture();
  const other = url.replace("11111111", "aaaaaaaa");
  const explicit = { ...target, id: "synthetic-replacement", detailUrl: other };
  const entries = await readTargetEntryPoints(root, "bmmb", [target, explicit]);
  assert.equal(entries.get(target.id), url);
  assert.equal(entries.get(explicit.id), other);
  const replacement = await readTargetEntryPoints(root, "bmmb", [{ ...target, detailUrl: other }]);
  assert.equal(replacement.get(target.id), other);
});
