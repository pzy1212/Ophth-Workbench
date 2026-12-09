import type { DiscoveredSubmission, SubmissionAction, SubmissionConnectionState, SubmissionJob, SubmissionPlatform, SubmissionProviderId, SubmissionRecord, SubmissionStatus, SubmissionsResponse } from "../../apps/web/src/lib/submissions-contract";

export interface Database { query(sql: string, values?: unknown[]): Promise<{ rows: Record<string, unknown>[]; rowCount: number | null }> }
export interface WorkerJob extends SubmissionJob { provider: SubmissionProviderId }
export interface ProviderMeta { id: SubmissionProviderId; label: string; platform: SubmissionPlatform; loginUrl: string }
export type SubmissionTarget = Omit<SubmissionRecord, "history"> & { updatedAt: string };
export interface SubmissionObservation { id: string; rawStatus: string; status: SubmissionStatus; statusDate?: string | null; title?: string | null; manuscriptId?: string | null; journal?: string | null }
type ExpectedTarget = Pick<SubmissionTarget, "id" | "updatedAt" | "title" | "manuscriptId" | "detailUrl">;
export const PROVIDERS: Readonly<Record<string, { label: string; platform: SubmissionPlatform; loginUrl: string }>>;
export const STATUSES: readonly SubmissionStatus[];
export const CONNECTION_STATES: readonly SubmissionConnectionState[];
export const ERROR_CODES: readonly string[];
export const REFRESH_INTERVAL_MS: number;
export class SubmissionError extends Error { code: string; status: number; constructor(code: string, status?: number) }
export function safeSubmissionError(value: unknown): string;
export function normalizeSubmissionKey(value: string): string;
export function validateSubmissionAction(value: unknown): SubmissionAction;
export function getProvider(db: Database, id: SubmissionProviderId): Promise<ProviderMeta | null>;
export function readSubmissions(db: Database): Promise<SubmissionsResponse>;
export function executeSubmissionAction(db: Database, input: unknown): Promise<unknown>;
export function enqueueJob(db: Database, input: { provider: SubmissionProviderId; action: "connect" | "refresh" | "discover" }): Promise<WorkerJob>;
export function heartbeat(db: Database, options?: { jobId?: string | null }): Promise<void>;
export function claimNextJob(db: Database): Promise<WorkerJob | null>;
export function finishJob(db: Database, input: { id: string; errorCode?: string | null }): Promise<void>;
export function listEnabledTargets(db: Database, provider: SubmissionProviderId): Promise<SubmissionTarget[]>;
export function setProviderState(db: Database, input: { provider: SubmissionProviderId; connectionState: SubmissionConnectionState; errorCode?: string | null }): Promise<void>;
export function markProviderError(db: Database, input: { provider: SubmissionProviderId; errorCode: string; connectionState?: SubmissionConnectionState; observedAt?: string; expectedTargets?: ExpectedTarget[] | null }): Promise<void>;
export function saveDiscovery(db: Database, input: { provider: SubmissionProviderId; candidates: DiscoveredSubmission[]; observedAt?: string }): Promise<{ count: number }>;
export function applyObservations(db: Database, input: { provider: SubmissionProviderId; observations: SubmissionObservation[]; observedAt?: string; expectedTargets?: ExpectedTarget[] | null }): Promise<{ applied: number; changed: number }>;
export function markTargetErrors(db: Database, input: { provider: SubmissionProviderId; errors: { id: string; errorCode: string }[]; observedAt?: string; expectedTargets?: ExpectedTarget[] | null }): Promise<void>;
export function enqueueDueRefreshes(db: Database): Promise<WorkerJob[]>;
export function recoverInterruptedJobs(db: Database, options?: { staleAfterSeconds?: number }): Promise<number>;
