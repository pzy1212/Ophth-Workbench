import "server-only";
import { createHash } from "node:crypto";
import type { Pool, QueryResultRow } from "pg";
import { normalizeStoredState } from "../snapshot-schema";
import { canonicalSnapshot, toSyncPayload, type RemoteSnapshot, type SyncWriteRequest } from "../sync-contract";
import { SyncHttpError } from "./sync-config";
import { syncTransaction } from "./sync-database";

const uuidPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const payloadKeys = ["version", "inboxItems", "projects", "reminders", "wardEncounters", "calendarEvents", "readingRecords", "personalEntries", "auditEvents"];

export function validateSyncWrite(value: unknown): SyncWriteRequest {
  if (value === null || typeof value !== "object" || Array.isArray(value)) throw new SyncHttpError(400, "invalid_snapshot");
  const candidate = value as Record<string, unknown>;
  if (Object.keys(candidate).some((key) => !["serverId", "expectedRevision", "mutationId", "snapshot"].includes(key)) ||
    typeof candidate.serverId !== "string" || !uuidPattern.test(candidate.serverId) ||
    typeof candidate.mutationId !== "string" || !uuidPattern.test(candidate.mutationId) ||
    typeof candidate.expectedRevision !== "number" || !Number.isSafeInteger(candidate.expectedRevision) || candidate.expectedRevision < 0 ||
    candidate.snapshot === null || typeof candidate.snapshot !== "object" || Array.isArray(candidate.snapshot) ||
    Object.keys(candidate.snapshot).length !== payloadKeys.length ||
    !payloadKeys.every((key) => Object.hasOwn(candidate.snapshot!, key))) throw new SyncHttpError(400, "invalid_snapshot");
  const normalized = normalizeStoredState(candidate.snapshot);
  if (!normalized) throw new SyncHttpError(400, "invalid_snapshot");
  return {
    serverId: candidate.serverId.toLowerCase(),
    expectedRevision: candidate.expectedRevision,
    mutationId: candidate.mutationId.toLowerCase(),
    snapshot: toSyncPayload(normalized),
  };
}

function revisionNumber(value: unknown): number {
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < 0) throw new SyncHttpError(503, "unavailable");
  return number;
}

function remoteSnapshot(row: QueryResultRow | undefined): RemoteSnapshot {
  if (!row) throw new SyncHttpError(503, "unavailable");
  return {
    protocol: 1,
    serverId: row.server_id as string,
    revision: revisionNumber(row.revision),
    contentHash: row.content_hash as string | null,
    updatedAt: row.updated_at ? new Date(row.updated_at as string | Date).toISOString() : null,
    snapshot: row.snapshot as RemoteSnapshot["snapshot"],
  };
}

export async function readRemoteSnapshot(pool: Pool): Promise<RemoteSnapshot> {
  const result = await pool.query("SELECT server_id, revision, content_hash, snapshot, updated_at FROM workbench_sync_state WHERE singleton = true");
  return remoteSnapshot(result.rows[0]);
}

export type SyncWriteResult = { conflict: boolean; remote: RemoteSnapshot };

export async function writeRemoteSnapshot(pool: Pool, input: SyncWriteRequest): Promise<SyncWriteResult> {
  const canonical = canonicalSnapshot(input.snapshot);
  const contentHash = createHash("sha256").update(canonical).digest("hex");
  const requestHash = createHash("sha256").update(JSON.stringify([input.serverId, input.expectedRevision, contentHash])).digest("hex");
  return syncTransaction(pool, async (client) => {
    const selected = await client.query("SELECT server_id, revision, content_hash, snapshot, updated_at FROM workbench_sync_state WHERE singleton = true FOR UPDATE");
    const current = remoteSnapshot(selected.rows[0]);
    if (current.serverId !== input.serverId) return { conflict: true, remote: current };
    const previous = await client.query("SELECT request_hash, revision, content_hash, created_at FROM workbench_sync_mutations WHERE mutation_id = $1", [input.mutationId]);
    const receipt = previous.rows[0];
    if (receipt) {
      if (receipt.request_hash !== requestHash) throw new SyncHttpError(422, "mutation_reused");
      return { conflict: false, remote: {
        protocol: 1, serverId: current.serverId, revision: revisionNumber(receipt.revision),
        contentHash: receipt.content_hash as string, updatedAt: new Date(receipt.created_at as string | Date).toISOString(), snapshot: input.snapshot,
      } };
    }
    if (current.revision !== input.expectedRevision) return { conflict: true, remote: current };
    if (current.revision >= Number.MAX_SAFE_INTEGER) throw new SyncHttpError(503, "unavailable");
    const nextRevision = current.revision + 1;
    const changed = await client.query("UPDATE workbench_sync_state SET revision = $1, content_hash = $2, snapshot = $3::jsonb, updated_at = clock_timestamp() WHERE singleton = true RETURNING server_id, revision, content_hash, snapshot, updated_at", [nextRevision, contentHash, canonical]);
    const remote = remoteSnapshot(changed.rows[0]);
    await client.query("INSERT INTO workbench_sync_versions (revision, content_hash, snapshot, created_at) VALUES ($1, $2, $3::jsonb, $4)", [nextRevision, contentHash, canonical, remote.updatedAt]);
    await client.query("INSERT INTO workbench_sync_mutations (mutation_id, request_hash, revision, content_hash, created_at) VALUES ($1, $2, $3, $4, $5)", [input.mutationId, requestHash, nextRevision, contentHash, remote.updatedAt]);
    await client.query("DELETE FROM workbench_sync_versions WHERE revision <= $1", [nextRevision - 100]);
    await client.query("INSERT INTO workbench_sync_audit (action, revision) VALUES ('snapshot.write', $1)", [nextRevision]);
    return { conflict: false, remote };
  });
}
