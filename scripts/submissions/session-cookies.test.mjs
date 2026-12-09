import assert from "node:assert/strict";
import { chmod, mkdtemp, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { restoreSessionCookies, saveSessionCookies } from "./session-cookies.mjs";

const scratch = process.env.TMPDIR;
if (!scratch || !path.isAbsolute(scratch)) throw new Error("Explicit task TMPDIR required");
const cookie = { name: "synthetic-session", value: "synthetic", domain: ".springernature.com", path: "/", expires: -1, httpOnly: true, secure: true, sameSite: "Lax" };
async function file() { return path.join(await mkdtemp(path.join(scratch, "submission-session-synthetic-")), "session-cookies.json"); }

test("session-only authentication cookies survive a reader restart in a private local file", async () => {
  const destination = await file();
  await saveSessionCookies({ cookies: async () => [cookie, { ...cookie, domain: "unrelated.example" }] }, "bmmb", destination);
  assert.equal((await stat(destination)).mode & 0o777, 0o600);
  assert.equal(JSON.parse(await readFile(destination, "utf8")).cookies.length, 1);
  let restored;
  await restoreSessionCookies({ addCookies: async (value) => { restored = value; } }, "bmmb", destination);
  assert.deepEqual(restored, [cookie]);
});

test("expired cookies are not restored and an empty saved session clears the old checkpoint", async () => {
  const destination = await file();
  await saveSessionCookies({ cookies: async () => [{ ...cookie, expires: 1 }] }, "bmmb", destination);
  await restoreSessionCookies({ addCookies: async () => assert.fail("Expired session restored") }, "bmmb", destination);
  await saveSessionCookies({ cookies: async () => [] }, "bmmb", destination);
  assert.deepEqual(JSON.parse(await readFile(destination, "utf8")).cookies, []);
});

test("session restore refuses wrong providers, foreign domains and exposed files", async () => {
  const destination = await file();
  for (const state of [{ version: 1, provider: "iovs", cookies: [cookie] }, { version: 1, provider: "bmmb", cookies: [{ ...cookie, domain: ".springernature.com.evil.example" }] }]) {
    await writeFile(destination, JSON.stringify(state), { mode: 0o600 });
    await assert.rejects(restoreSessionCookies({}, "bmmb", destination), { message: "private_session_invalid" });
  }
  await chmod(destination, 0o644);
  await assert.rejects(restoreSessionCookies({}, "bmmb", destination), { message: "private_session_invalid" });
});
