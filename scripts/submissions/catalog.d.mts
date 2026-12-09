import type { SubmissionPlatform, SubmissionProviderId } from "../../apps/web/src/lib/submissions-contract";

export interface JournalPreset {
  readonly id: string;
  readonly providerId: SubmissionProviderId;
  readonly providerLabel: string;
  readonly name: string;
  readonly fullName: string;
  readonly aliases: readonly string[];
  readonly platform: SubmissionPlatform;
  readonly loginUrl: string;
  readonly category: string;
  readonly featured: boolean;
}

export interface ResolvedPortal {
  providerId: SubmissionProviderId;
  providerLabel: string;
  platform: SubmissionPlatform;
  loginUrl: string;
  detailUrl: string | null;
  journalName: string | null;
}

export interface SmartSubmissionParseResult {
  url: string | null;
  detailUrl: string | null;
  portal: ResolvedPortal | null;
  journalName: string | null;
  title: string | null;
  manuscriptId: string | null;
  extractedFields: ("detailUrl" | "portal" | "journalName" | "manuscriptId" | "title")[];
}

export const SUBMISSION_PLATFORMS: readonly SubmissionPlatform[];
export const PLATFORM_LABELS: Readonly<Record<SubmissionPlatform, string>>;
export const JOURNAL_PRESETS: readonly JournalPreset[];
export const BUILTIN_PROVIDERS: Readonly<Record<string, { id: string; label: string; platform: SubmissionPlatform; loginUrl: string }>>;

export function isSafeProviderId(value: unknown): value is SubmissionProviderId;
export function isValidPlatform(value: unknown): value is SubmissionPlatform;
export function isPublicHttpsHost(hostname: string): boolean;
export function isSafePortalUrl(input: unknown): boolean;
export function isSnappDetailUrl(input: unknown): boolean;
export function cleanSnappDetailUrl(input: unknown): string | null;
export function allowedHostsForProvider(provider: string | { platform: SubmissionPlatform; loginUrl: string }): { hosts: string[]; authHosts: string[] };
export function findJournalPreset(query: string): JournalPreset | null;
export function canonicalJournalName(rawJournal: unknown): string | null;
export function normalizePortalLoginUrl(rawUrl: unknown): string | null;
export function resolvePortalFromUrl(rawUrl: unknown, journalNameHint?: string): ResolvedPortal | null;
export function parseSmartSubmissionInput(rawInput: string): SmartSubmissionParseResult;
