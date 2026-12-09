import "server-only";
import type { Pool } from "pg";
import { executeSubmissionAction, readSubmissions, SubmissionError, validateSubmissionAction } from "../../../../../scripts/submissions/database.mjs";
import type { SubmissionAction, SubmissionsResponse } from "../submissions-contract";
import { SyncHttpError } from "./sync-config";

export function submissionsEnabled(): boolean { return process.env.WORKBENCH_SUBMISSIONS_ENABLED === "1"; }

function translateError(error: unknown): never {
  if (error instanceof SubmissionError) throw new SyncHttpError(error.status, error.code);
  throw error;
}

export function parseSubmissionAction(value: unknown): SubmissionAction {
  try { return validateSubmissionAction(value); } catch (error) { return translateError(error); }
}

export async function readSubmissionCatalog(pool: Pool): Promise<SubmissionsResponse> {
  return readSubmissions(pool);
}

export async function mutateSubmissionCatalog(pool: Pool, value: unknown): Promise<SubmissionsResponse> {
  const action = parseSubmissionAction(value);
  try { await executeSubmissionAction(pool, action); } catch (error) { translateError(error); }
  return readSubmissionCatalog(pool);
}
