import { isIsoDateTime, normalizeStoredState, type PersistedState } from "./snapshot-schema";
import {
  hashSnapshot,
  toSyncPayload,
  type RemoteSnapshot,
  type SyncBinding,
  type SyncPayload,
  type SyncStatusResponse,
  type SyncWriteRequest,
} from "./sync-contract";

export type SyncPhase = "disabled" | "unconfigured" | "signed-out" | "unlinked" | "syncing" | "current" | "pending" | "offline" | "conflict" | "error";
export type SyncClientState = {
  phase: SyncPhase;
  configured: boolean;
  authenticated: boolean;
  localAccess?: boolean;
  remote: RemoteSnapshot | null;
  lastError: string | null;
  lastSyncedAt: string | null;
  backup: SyncStatusResponse["backup"] | null;
};

export type SyncLocalState = {
  snapshot: PersistedState;
  binding: SyncBinding | null;
  persistence: string;
  ready: boolean;
  // Changes only when the entire local workspace is imported, reset, or replaced.
  epoch: number;
  // A manual reset/import can suspend automatic linking across page reloads.
  autoConnect?: boolean;
};
export type SyncExpectedBinding = Pick<SyncLocalState, "binding" | "epoch">;
export type SyncExpectedSnapshot = SyncExpectedBinding & Pick<SyncLocalState, "snapshot">;
export type SyncLocalAdapter = {
  getLocal: () => SyncLocalState;
  commitBinding: (binding: SyncBinding, expected: SyncExpectedBinding) => boolean;
  applyRemote: (snapshot: SyncPayload, binding: SyncBinding, expected: SyncExpectedSnapshot) => boolean;
};

type ClientOptions = {
  fetch?: typeof globalThis.fetch;
  hash?: typeof hashSnapshot;
  now?: () => string;
  mutationId?: () => string;
  isOnline?: () => boolean;
  debounceMs?: number;
  pollMs?: number;
  requestTimeoutMs?: number;
};

class SyncFailure extends Error {
  constructor(readonly code: "session" | "invalid" | "http" | "conflict", message: string, readonly remote?: RemoteSnapshot) {
    super(message);
  }
}

function sameBinding(a: SyncBinding | null, b: SyncBinding | null) {
  return a === b || (a !== null && b !== null && a.serverId === b.serverId && a.revision === b.revision && a.contentHash === b.contentHash);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isEmptySnapshot(snapshot: SyncPayload) {
  return [snapshot.inboxItems, snapshot.projects, snapshot.reminders, snapshot.wardEncounters,
    snapshot.calendarEvents, snapshot.readingRecords, snapshot.personalEntries, snapshot.auditEvents]
    .every((records) => records.length === 0);
}

/** Same-origin, single-flight sync with conservative first-use local linking. */
export class SyncClient {
  private state: SyncClientState = {
    phase: "disabled", configured: false, authenticated: false, localAccess: false, remote: null,
    lastError: null, lastSyncedAt: null, backup: null,
  };
  private listeners = new Set<() => void>();
  private active: Promise<boolean> | null = null;
  private controller: AbortController | null = null;
  private debounce: ReturnType<typeof setTimeout> | null = null;
  private poll: ReturnType<typeof setInterval> | null = null;
  private running = false;
  private applyingLocal = false;
  private generation = 0;
  private locallySignedOut = false;
  private readonly initialEpoch: number;
  private readonly fetcher: typeof globalThis.fetch;
  private readonly hash: typeof hashSnapshot;
  private readonly now: () => string;
  private readonly mutationId: () => string;
  private readonly isOnline: () => boolean;
  private readonly debounceMs: number;
  private readonly pollMs: number;
  private readonly requestTimeoutMs: number;

  constructor(private readonly adapter: SyncLocalAdapter, options: ClientOptions = {}) {
    this.initialEpoch = adapter.getLocal().epoch;
    this.fetcher = options.fetch ?? ((...args) => globalThis.fetch(...args));
    this.hash = options.hash ?? hashSnapshot;
    this.now = options.now ?? (() => new Date().toISOString());
    this.mutationId = options.mutationId ?? (() => globalThis.crypto.randomUUID());
    this.isOnline = options.isOnline ?? (() => typeof navigator === "undefined" || navigator.onLine);
    this.debounceMs = options.debounceMs ?? 700;
    this.pollMs = options.pollMs ?? 8000;
    this.requestTimeoutMs = options.requestTimeoutMs ?? 15000;
  }

  getState = (): SyncClientState => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  private update(patch: Partial<SyncClientState>) {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener();
  }

  start = () => {
    if (this.running) return;
    this.running = true;
    void this.refresh();
    this.poll = setInterval(() => { void this.refresh(); }, this.pollMs);
  };

  stop = () => {
    this.running = false;
    this.generation += 1;
    this.controller?.abort();
    if (this.poll !== null) clearInterval(this.poll);
    if (this.debounce !== null) clearTimeout(this.debounce);
    this.poll = null;
    this.debounce = null;
  };

  notifyLocalChange = () => {
    if (this.applyingLocal) return;
    const local = this.adapter.getLocal();
    if (!local.binding && this.state.authenticated) {
      const detached = local.autoConnect === false || local.epoch !== this.initialEpoch;
      this.update({ phase: this.state.localAccess ? (detached || this.state.phase === "conflict" ? "conflict" : "pending") : "unlinked", lastSyncedAt: null,
        ...(this.state.localAccess && detached ? { lastError: "当前页面记录已重置或导入，请选择保留的版本。" } : {}) });
    } else if (local.binding && this.state.authenticated && this.state.phase !== "conflict") {
      if (local.persistence !== "saved") this.blockedStorage();
      else this.update({ phase: "pending" });
    }
    if (!this.running || (!local.binding && !this.state.localAccess)) return;
    if (this.debounce !== null) clearTimeout(this.debounce);
    this.debounce = setTimeout(() => {
      this.debounce = null;
      void this.refresh();
    }, this.debounceMs);
  };

  private blockedStorage() {
    this.update({ phase: "error", lastError: "本机数据尚未安全保存，请先处理本机存储问题。" });
    return false;
  }

  private usable(local: SyncLocalState) {
    if (!local.ready) return false;
    return local.persistence === "saved" || this.blockedStorage();
  }

  private sameWorkspace(expected: SyncExpectedBinding) {
    const current = this.adapter.getLocal();
    return current.epoch === expected.epoch && sameBinding(current.binding, expected.binding);
  }

  private binding(remote: RemoteSnapshot): SyncBinding {
    if (!remote.contentHash) throw new SyncFailure("invalid", "同步服务返回了无效的数据版本。");
    return { serverId: remote.serverId, revision: remote.revision, contentHash: remote.contentHash, syncedAt: this.now() };
  }

  private async validateRemote(value: unknown): Promise<RemoteSnapshot> {
    if (!isRecord(value) || value.protocol !== 1 || typeof value.serverId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value.serverId) ||
      !Number.isSafeInteger(value.revision) || (value.revision as number) < 0) {
      throw new SyncFailure("invalid", "同步服务返回了无效的数据格式。");
    }
    if (value.snapshot === null) {
      if (value.revision !== 0 || value.contentHash !== null || value.updatedAt !== null) {
        throw new SyncFailure("invalid", "同步服务返回了无效的空数据版本。");
      }
      return value as RemoteSnapshot;
    }
    const snapshot = normalizeStoredState(value.snapshot);
    if (!snapshot || typeof value.contentHash !== "string" || !/^[a-f0-9]{64}$/.test(value.contentHash) ||
      !isIsoDateTime(value.updatedAt) || (value.revision as number) < 1 || await this.hash(snapshot) !== value.contentHash) {
      throw new SyncFailure("invalid", "同步数据校验失败，本机内容已保留。");
    }
    return { protocol: 1, serverId: value.serverId, revision: value.revision as number, contentHash: value.contentHash, updatedAt: value.updatedAt, snapshot: toSyncPayload(snapshot) };
  }

  private async request(path: "/api/sync/status" | "/api/sync/session" | "/api/sync/snapshot", method = "GET", body?: unknown): Promise<unknown> {
    const controller = new AbortController();
    this.controller = controller;
    const timeout = setTimeout(() => controller.abort(), this.requestTimeoutMs);
    try {
      const response = await this.fetcher(path, {
        method, credentials: "same-origin", cache: "no-store", redirect: "error",
        signal: controller.signal,
        ...(method === "GET" ? {} : { headers: { "Content-Type": "application/json" } }),
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      if (response.status === 401) throw new SyncFailure("session", "同步会话已结束，请重新解锁。本机数据已保留。");
      const value: unknown = response.status === 204 ? null : await response.json();
      if (response.status === 409 && isRecord(value)) {
        throw new SyncFailure("conflict", "另一台设备已更新数据，请选择保留的版本。", await this.validateRemote(value.remote));
      }
      if (!response.ok) throw new SyncFailure("http", response.status === 413 ? "同步数据超过服务器容量限制，本机数据已保留。" : "同步服务暂时无法完成请求，请稍后重试。");
      return value;
    } finally {
      clearTimeout(timeout);
      if (this.controller === controller) this.controller = null;
    }
  }

  private failure(error: unknown, generation: number) {
    if (generation !== this.generation) return false;
    if (error instanceof SyncFailure) {
      if (error.code === "session") this.update({ phase: "signed-out", authenticated: false, lastError: error.message });
      else if (error.code === "conflict") this.update({ phase: "conflict", remote: error.remote ?? null,
        lastError: this.state.localAccess ? "本机保存的记录已有更新，请选择保留的版本。" : error.message });
      else this.update({ phase: "error", lastError: error.message });
    } else {
      this.update({ phase: "offline", lastError: "暂时无法连接同步服务，本机数据已保留，连接恢复后会重试。" });
    }
    return false;
  }

  private run(operation: (generation: number) => Promise<boolean>): Promise<boolean> {
    if (this.active) return this.active;
    const generation = this.generation;
    const pending = operation(generation).catch((error: unknown) => this.failure(error, generation));
    this.active = pending;
    void pending.finally(() => { if (this.active === pending) this.active = null; });
    return pending;
  }

  private async exclusive(operation: (generation: number) => Promise<boolean>) {
    while (this.active) await this.active;
    return this.run(operation);
  }

  private valid(generation: number) { return generation === this.generation; }

  refresh = (): Promise<boolean> => this.run(async (generation) => {
    if (!this.isOnline()) {
      this.update({ phase: "offline", lastError: "当前离线，连接恢复后会重试同步。" });
      return false;
    }
    const status = await this.request("/api/sync/status");
    if (!this.valid(generation)) return false;
    if (!isRecord(status) || typeof status.configured !== "boolean" || typeof status.authenticated !== "boolean" ||
      (status.localAccess !== undefined && typeof status.localAccess !== "boolean")) {
      throw new SyncFailure("invalid", "同步服务状态格式无效。");
    }
    const configured = status.configured;
    const localAccess = configured && status.localAccess === true;
    const authenticated = configured && status.authenticated && (localAccess || !this.locallySignedOut);
    if (status.backup !== undefined && (!isRecord(status.backup) ||
      ![status.backup.lastSuccessAt, status.backup.lastRestoreCheckAt, status.backup.lastErrorAt].every((date) => date === null || isIsoDateTime(date)))) {
      throw new SyncFailure("invalid", "同步服务备份状态格式无效。");
    }
    this.update({ configured, authenticated, localAccess, backup: (status.backup ?? null) as SyncClientState["backup"], lastError: null });
    if (!configured || !authenticated) {
      this.update({ phase: configured ? "signed-out" : "unconfigured", remote: null });
      return true;
    }
    const before = this.adapter.getLocal();
    if (!this.usable(before)) return false;
    const remote = await this.validateRemote(await this.request("/api/sync/snapshot"));
    if (!this.valid(generation)) return false;
    this.update({ remote });
    const local = this.adapter.getLocal();
    if (!this.usable(local)) return false;
    // A reset/import while a request is in flight must not revive a binding.
    if (!this.sameWorkspace(before)) {
      return localAccess && !local.binding ? this.conflict(remote, "当前页面记录已重置或导入，请选择保留的版本。") : false;
    }
    if (!local.binding) {
      if (localAccess) return this.autoConnect(remote, local, generation);
      this.update({ phase: "unlinked", lastSyncedAt: null });
      return true;
    }
    if (local.binding.serverId !== remote.serverId) {
      if (localAccess) return this.conflict(remote, "本机保存位置已改变，请选择保留的版本。");
      this.update({ phase: "unlinked", lastSyncedAt: null });
      return true;
    }
    if (!remote.snapshot || remote.revision < local.binding.revision) return this.conflict(remote);
    const localHash = await this.hash(local.snapshot);
    if (!this.valid(generation) || !this.sameWorkspace(local)) return false;
    if (localHash === remote.contentHash) return this.acknowledge(remote, local, localHash);
    if (remote.revision === local.binding.revision && remote.contentHash === local.binding.contentHash) {
      return this.upload(remote, local, generation, localHash);
    }
    if (remote.revision > local.binding.revision && remote.contentHash === local.binding.contentHash) {
      // A no-content remote revision can safely advance the CAS baseline.
      const acknowledged = this.acknowledge(remote, local, localHash);
      if (acknowledged) this.notifyLocalChange();
      return acknowledged;
    }
    if (localHash === local.binding.contentHash && remote.revision > local.binding.revision) {
      return this.apply(remote, local);
    }
    return this.conflict(remote);
  });

  private async autoConnect(remote: RemoteSnapshot, local: SyncLocalState, generation: number) {
    if (local.autoConnect === false || local.epoch !== this.initialEpoch) {
      return this.conflict(remote, "当前页面记录已重置或导入，请选择保留的版本。");
    }
    const localHash = await this.hash(local.snapshot);
    if (!this.valid(generation) || !this.sameWorkspace(local)) return false;
    if (this.adapter.getLocal().autoConnect === false) return this.conflict(remote, "当前页面记录已重置或导入，请选择保留的版本。");
    if (localHash === remote.contentHash) return this.acknowledge(remote, local, localHash);
    if (!remote.snapshot || isEmptySnapshot(remote.snapshot)) return this.upload(remote, local, generation, localHash);
    if (isEmptySnapshot(local.snapshot)) return this.apply(remote, local);
    return this.conflict(remote);
  }

  private conflict(remote: RemoteSnapshot, message?: string) {
    this.update({ phase: "conflict", remote, lastError: message ?? (this.state.localAccess
      ? "当前页面和本机保存的记录不同，请选择保留的版本。" : "本机和服务器都有更新，请选择保留的版本。") });
    return false;
  }

  private acknowledge(remote: RemoteSnapshot, expected: SyncLocalState, uploadedHash: string) {
    const local = this.adapter.getLocal();
    if (!this.usable(local) || !this.sameWorkspace(expected)) return false;
    const unchangedBinding = local.binding?.serverId === remote.serverId && local.binding.revision === remote.revision && local.binding.contentHash === remote.contentHash;
    const binding = unchangedBinding ? local.binding! : this.binding(remote);
    const changed = local.snapshot !== expected.snapshot || uploadedHash !== remote.contentHash;
    if (!unchangedBinding) {
      this.applyingLocal = true;
      try {
        if (!this.adapter.commitBinding(binding, expected)) return this.blockedStorage();
      } finally { this.applyingLocal = false; }
    }
    this.update({ phase: changed ? "pending" : "current", remote, lastSyncedAt: binding.syncedAt, lastError: null });
    if (changed) this.notifyLocalChange();
    return true;
  }

  private apply(remote: RemoteSnapshot, expected: SyncLocalState) {
    if (!remote.snapshot) {
      this.update({ phase: this.state.localAccess ? "conflict" : "unlinked", lastError: this.state.localAccess
        ? "本机尚未保存记录，请选择保留当前页面记录。" : "服务器尚无数据，请先选择用本机数据建立同步。" });
      return false;
    }
    const local = this.adapter.getLocal();
    if (!this.usable(local) || !this.sameWorkspace(expected)) return false;
    if (local.snapshot !== expected.snapshot) {
      this.update({ phase: "pending", lastError: "操作期间本机数据已改变，已保留最新编辑，请重新选择。" });
      return false;
    }
    const binding = this.binding(remote);
    this.applyingLocal = true;
    try {
      if (!this.adapter.applyRemote(remote.snapshot, binding, expected)) return this.blockedStorage();
    } finally { this.applyingLocal = false; }
    this.update({ phase: "current", remote, lastSyncedAt: binding.syncedAt, lastError: null });
    return true;
  }

  private async upload(remote: RemoteSnapshot, local: SyncLocalState, generation: number, knownHash?: string) {
    if (!this.usable(this.adapter.getLocal()) || !this.sameWorkspace(local)) return false;
    const uploadedHash = knownHash ?? await this.hash(local.snapshot);
    if (!this.valid(generation) || !this.sameWorkspace(local) || !this.usable(this.adapter.getLocal())) return false;
    this.update({ phase: "syncing", lastError: null });
    const write: SyncWriteRequest = {
      serverId: remote.serverId, expectedRevision: remote.revision,
      mutationId: this.mutationId(), snapshot: toSyncPayload(local.snapshot),
    };
    const result = await this.validateRemote(await this.request("/api/sync/snapshot", "PUT", write));
    if (!this.valid(generation)) return false;
    if (result.serverId !== remote.serverId || result.contentHash !== uploadedHash || result.revision <= remote.revision) {
      throw new SyncFailure("invalid", "服务器未确认上传版本，本机数据已保留。");
    }
    return this.acknowledge(result, local, uploadedHash);
  }

  signIn = (password: string): Promise<boolean> => this.exclusive(async (generation) => {
    await this.request("/api/sync/session", "POST", { password });
    if (!this.valid(generation)) return false;
    this.locallySignedOut = false;
    this.update({ authenticated: true, phase: "unlinked", lastError: null });
    // The status/snapshot fetch runs after this single-flight operation is released.
    queueMicrotask(() => { void this.active?.then(() => this.refresh()); });
    return true;
  });

  signOut = (): Promise<boolean> => {
    if (this.state.localAccess) return this.refresh();
    this.generation += 1;
    this.locallySignedOut = true;
    this.controller?.abort();
    if (this.debounce !== null) clearTimeout(this.debounce);
    this.debounce = null;
    this.update({ authenticated: false, phase: "signed-out", remote: null, lastError: null });
    return this.exclusive(async (generation) => {
      await this.request("/api/sync/session", "DELETE");
      return this.valid(generation);
    });
  };

  connect = (direction: "local" | "remote"): Promise<boolean> => {
    const expected = this.adapter.getLocal();
    const chosenRemote = this.state.remote;
    return this.exclusive(async (generation) => {
      if (!this.state.authenticated || !this.usable(expected) || !this.sameWorkspace(expected)) return false;
      const remote = chosenRemote ?? await this.validateRemote(await this.request("/api/sync/snapshot"));
      if (!this.valid(generation) || !this.sameWorkspace(expected)) return false;
      this.update({ remote });
      return direction === "local" ? this.upload(remote, expected, generation) : this.apply(remote, expected);
    });
  };

  resolveConflict = (direction: "local" | "remote"): Promise<boolean> => {
    if (this.state.phase !== "conflict") return Promise.resolve(false);
    return this.connect(direction);
  };
}
