import assert from "node:assert/strict";
import { test } from "node:test";
import { createRemoteLogin } from "./remote-login.mjs";

function setup() {
  const calls = [];
  let url = "https://login.springernature.com/";
  const remote = createRemoteLogin({
    open: async () => ({
      allowed: (location) => location === "https://login.springernature.com/",
      cookieChoice: async () => true,
      close: async () => calls.push("close"),
      page: {
        url: () => url,
        screenshot: async (options) => { assert.equal(options.path, undefined); return Buffer.from("synthetic frame"); },
        mouse: {
          click: async (x, y) => calls.push(["click", x, y]),
          move: async (x, y) => calls.push(["move", x, y]),
          wheel: async (x, y) => calls.push(["wheel", x, y]),
        },
        keyboard: { insertText: async (text) => calls.push(["typing", text]) },
      },
    }),
    canStart: () => true,
    enqueue: async () => calls.push("refresh"),
  });
  return { remote, calls, setUrl: (value) => { url = value; } };
}

test("one owner can view and operate a login, then enqueue a refresh after the browser session is saved", async () => {
  const { remote, calls } = setup();
  const { data: { id } } = await remote.handle("owner", { action: "start" });
  assert.equal(remote.active, true);
  assert.equal((await remote.handle("owner", { action: "start" })).status, 409);
  assert.equal((await remote.handle("stranger", { action: "frame", id })).status, 404);
  assert.equal((await remote.handle("owner", { action: "frame", id: "different session" })).status, 404);
  const frame = await remote.handle("owner", { action: "frame", id });
  assert.equal(frame.hostname, "login.springernature.com");
  assert.equal(frame.cookieChoice, true);
  assert.equal(frame.frame.toString(), "synthetic frame");
  const operation = { action: "input", id, inputs: [{ type: "scroll", x: 25, y: 35, deltaY: 150 }, { type: "click", x: 24, y: 40 }, { type: "text", text: "synthetic input" }] };
  assert.equal((await remote.handle("owner", operation)).status, 200);
  assert.deepEqual(calls, [["move", 25, 35], ["wheel", 0, 150], ["click", 24, 40], ["typing", "synthetic input"]]);
  assert.equal((await remote.handle("owner", { action: "finish", id })).status, 200);
  assert.deepEqual(calls.slice(-2), ["close", "refresh"]);
  assert.equal(remote.active, false);
});

test("unapproved sites and commands are refused, and closing the window does not record a manuscript observation", async () => {
  const { remote, calls, setUrl } = setup();
  const { data: { id } } = await remote.handle("owner", { action: "start" });
  assert.equal((await remote.handle("owner", { action: "input", id, inputs: [{ type: "click", x: 1000, y: 20 }] })).status, 400);
  assert.equal((await remote.handle("owner", { action: "input", id, inputs: [{ type: "scroll", x: 20, y: 680, deltaY: 10 }] })).status, 400);
  assert.equal((await remote.handle("owner", { action: "input", id, inputs: [{ type: "key", key: "Control+l" }] })).status, 400);
  setUrl("https://example.invalid/");
  assert.equal((await remote.handle("owner", { action: "frame", id })).status, 409);
  assert.equal((await remote.handle("owner", { action: "input", id, inputs: [{ type: "click", x: 20, y: 20 }] })).status, 409);
  await remote.handle("owner", { action: "cancel", id });
  assert.equal((await remote.handle("owner", { action: "frame", id })).status, 404);
  assert.deepEqual(calls, ["close"]);
});
