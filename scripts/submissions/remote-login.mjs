import { randomUUID } from "node:crypto";
import { chmod, lstat, unlink } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import { privateDirectory } from "../sync/lib.mjs";

export const remoteLoginViewport = { width: 1000, height: 680 };
const lifetime = 10 * 60_000;
const requestLimit = 4096;
const keys = new Set(["Tab", "Shift+Tab", "Enter", "Backspace", "Delete", "Escape", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "Control+a", "Control+z"]);

export function remoteLoginSocket(runtimeDir) {
  return path.join(runtimeDir, "submissions", "remote-login.sock");
}

function validInput(input) {
  if (!input || typeof input !== "object") return false;
  const inRange = (value, limit) => Number.isInteger(value) && value >= 0 && value < limit;
  switch (input.type) {
    case "click": return inRange(input.x, remoteLoginViewport.width) && inRange(input.y, remoteLoginViewport.height);
    case "scroll": {
      const delta = input.deltaY ?? input.y;
      if (!Number.isInteger(delta) || Math.abs(delta) > 900) return false;
      return input.deltaY === undefined || (inRange(input.x, remoteLoginViewport.width) && inRange(input.y, remoteLoginViewport.height));
    }
    case "key": return keys.has(input.key);
    case "text": return typeof input.text === "string" && input.text.length > 0 && input.text.length <= 512 && !/[\u0000-\u001f\u007f]/u.test(input.text);
    default: return false;
  }
}

async function applyInput(page, input) {
  switch (input.type) {
    case "click": await page.mouse.click(input.x, input.y); break;
    case "scroll":
      if (input.deltaY !== undefined) await page.mouse.move(input.x, input.y);
      await page.mouse.wheel(0, input.deltaY ?? input.y);
      break;
    case "key": await page.keyboard.press(input.key); break;
    case "text": await page.keyboard.insertText(input.text); break;
  }
}

export function createRemoteLogin({ open, canStart, enqueue, timeoutMs = lifetime }) {
  let session = null;

  async function close(entry) {
    if (session !== entry) return;
    if (entry.closing) return entry.closing;
    clearTimeout(entry.timer);
    entry.closing = (async () => {
      try { await entry.browser?.close(); }
      finally { session = null; }
    })();
    return entry.closing;
  }

  function expire(entry) {
    if (session !== entry) return;
    entry.expired = true;
    if (!entry.pending) void close(entry).catch(() => undefined);
  }

  const fail = (status, error) => ({ status, data: { error } });
  return {
    get active() { return session !== null; },
    async close() { if (session) await close(session).catch(() => undefined); },
    async handle(owner, body) {
      if (!body || typeof body !== "object") return fail(400, "invalid_request");
      if (body.action === "start") {
        if (session || !canStart()) return fail(409, "remote_busy");
        const entry = { owner, id: randomUUID(), browser: null, displayedUrl: null, pending: true, expired: false, timer: null, closing: null };
        session = entry;
        entry.timer = setTimeout(() => expire(entry), timeoutMs);
        entry.timer.unref();
        try {
          entry.browser = await open();
          return { status: 200, data: { id: entry.id, ...remoteLoginViewport } };
        } catch {
          await close(entry).catch(() => undefined);
          return fail(503, "browser_unavailable");
        } finally {
          entry.pending = false;
          if (entry.expired) await close(entry).catch(() => undefined);
        }
      }
      const entry = session;
      if (!entry || entry.owner !== owner || entry.id !== body.id || entry.expired) return fail(404, "remote_expired");
      if (body.action === "cancel") {
        expire(entry);
        return { status: 200, data: {} };
      }
      if (entry.pending) return fail(409, "remote_busy");
      entry.pending = true;
      try {
        const { page, allowed } = entry.browser;
        if (body.action === "finish") {
          // Keep the lease until the browser has saved its session and the normal refresh is queued.
          await entry.browser.close();
          entry.browser = null;
          await enqueue();
          return { status: 200, data: {} };
        }
        if (!allowed(page.url())) return fail(409, "remote_navigation");
        if (body.action === "frame") {
          const current = page.url();
          const cookieChoice = await entry.browser.cookieChoice?.();
          const frame = await page.screenshot({ type: "jpeg", quality: 68, timeout: 4000 });
          if (entry.expired) return fail(404, "remote_expired");
          if (current !== page.url()) return fail(409, "remote_navigation");
          entry.displayedUrl = current;
          return { status: 200, frame, hostname: new URL(current).hostname, cookieChoice };
        }
        if (body.action !== "input" || !Array.isArray(body.inputs) || body.inputs.length < 1 || body.inputs.length > 24 || !body.inputs.every(validInput)) return fail(400, "invalid_request");
        for (const input of body.inputs) {
          if (entry.displayedUrl !== page.url()) return fail(409, "remote_navigation");
          await applyInput(page, input);
        }
        return { status: 200, data: {} };
      } catch {
        return fail(503, "browser_unavailable");
      } finally {
        entry.pending = false;
        if (entry.expired || body.action === "finish") await close(entry).catch(() => undefined);
      }
    },
  };
}

async function readRequest(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > requestLimit) throw new Error("invalid_request");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

export async function listenForRemoteLogin(runtimeDir, remote) {
  const socket = remoteLoginSocket(runtimeDir);
  // The worker's database advisory lock is held before replacing a stale socket.
  await privateDirectory(path.dirname(socket));
  const existing = await lstat(socket).catch((error) => { if (error.code !== "ENOENT") throw error; });
  if (existing?.isSocket()) await unlink(socket);
  const server = createServer({ requestTimeout: 35_000, headersTimeout: 10_000 }, async (request, response) => {
    const owner = request.headers["x-workbench-owner"];
    if (request.url !== "/" || request.method !== "POST" || typeof owner !== "string" || !/^[a-f0-9]{64}$/u.test(owner)) {
      response.writeHead(404).end();
      return;
    }
    try {
      const result = await remote.handle(owner, await readRequest(request));
      if (result.frame) {
        response.writeHead(result.status, {
          "content-type": "image/jpeg", "x-workbench-provider-host": result.hostname,
          ...(result.cookieChoice ? { "x-workbench-cookie-choice": "required" } : {}),
        }).end(result.frame);
        return;
      }
      response.writeHead(result.status, { "content-type": "application/json" }).end(JSON.stringify(result.data));
    } catch {
      response.writeHead(400, { "content-type": "application/json" }).end('{"error":"invalid_request"}');
    }
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject).listen(socket, () => { server.off("error", reject); resolve(); });
  });
  await chmod(socket, 0o600).catch((error) => { server.close(); throw error; });
  return async () => {
    await new Promise((resolve) => server.close(resolve));
    await remote.close();
  };
}
