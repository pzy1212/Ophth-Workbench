import { lstat, readFile } from "node:fs/promises";
import { privateWrite } from "../sync/lib.mjs";
import { allowedHostsForProvider } from "./catalog.mjs";

function providerCookie(provider, cookie) {
  if (!cookie || typeof cookie.domain !== "string" || typeof cookie.name !== "string" || typeof cookie.value !== "string" || typeof cookie.path !== "string" ||
    !Number.isFinite(cookie.expires) || typeof cookie.httpOnly !== "boolean" || typeof cookie.secure !== "boolean" || !["Strict", "Lax", "None"].includes(cookie.sameSite)) return false;
  const domain = cookie.domain.replace(/^\./u, "").toLowerCase();
  const { hosts, authHosts } = allowedHostsForProvider(provider);
  if (hosts.some((host) => domain === host || domain.endsWith(`.${host}`))) return true;
  return authHosts.some((host) => domain === host);
}

export async function restoreSessionCookies(context, provider, file, now = Date.now()) {
  const providerId = typeof provider === "string" ? provider : provider?.id;
  let state;
  try {
    const stat = await lstat(file);
    if (!stat.isFile() || stat.isSymbolicLink() || (stat.mode & 0o077) !== 0 || stat.size > 1024 * 1024) throw new Error();
    state = JSON.parse(await readFile(file, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return;
    throw new Error("private_session_invalid");
  }
  if (state?.version !== 1 || state.provider !== providerId || !Array.isArray(state.cookies) || !state.cookies.every((cookie) => providerCookie(provider, cookie))) throw new Error("private_session_invalid");
  const cookies = state.cookies.filter((cookie) => cookie.expires === -1 || cookie.expires * 1000 > now);
  if (cookies.length) await context.addCookies(cookies);
}

export async function saveSessionCookies(context, provider, file) {
  const providerId = typeof provider === "string" ? provider : provider?.id;
  const cookies = (await context.cookies()).filter((cookie) => providerCookie(provider, cookie));
  await privateWrite(file, JSON.stringify({ version: 1, provider: providerId, cookies }) + "\n", { replace: true });
}
