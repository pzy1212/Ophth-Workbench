import "server-only";

export class SyncHttpError extends Error {
  constructor(readonly status: number, readonly code: string) {
    super(code);
  }
}

export type SyncConfig = {
  databaseUrl: string;
  passwordHash: string;
  allowedOrigins: string[];
};

export function isLoopbackHostname(hostname: string): boolean {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]";
}

export function isLocalSyncOrigin(origin: string): boolean {
  const url = new URL(origin);
  return url.protocol === "http:" && isLoopbackHostname(url.hostname);
}

export function syncConfig(): SyncConfig | null {
  if (process.env.WORKBENCH_SYNC_ENABLED !== "1") return null;
  const databaseUrl = process.env.WORKBENCH_DATABASE_URL;
  const passwordHash = process.env.WORKBENCH_PASSWORD_HASH;
  const origins = process.env.WORKBENCH_ALLOWED_ORIGINS?.split(",").map((item) => item.trim()).filter(Boolean);
  if (!databaseUrl || !origins?.length) {
    throw new SyncHttpError(503, "unavailable");
  }
  const allowedOrigins = origins.map((origin) => {
    try {
      const url = new URL(origin);
      if (url.origin !== origin || url.username || url.password ||
        (url.protocol !== "https:" && !isLocalSyncOrigin(origin))) throw new Error();
      return url.origin;
    } catch {
      throw new SyncHttpError(503, "unavailable");
    }
  });
  // Loopback is the owner's workstation. Private HTTPS access still requires a
  // password, even when both origins use the same server and database.
  if (allowedOrigins.some((origin) => !isLocalSyncOrigin(origin)) &&
    (!passwordHash || !/^scrypt:(?:[a-f0-9]{2}){16,64}:[a-f0-9]{128}$/i.test(passwordHash))) {
    throw new SyncHttpError(503, "unavailable");
  }
  return { databaseUrl, passwordHash: passwordHash ?? "", allowedOrigins };
}

export function requireSyncConfig(): SyncConfig {
  const config = syncConfig();
  if (!config) throw new SyncHttpError(503, "unavailable");
  return config;
}
