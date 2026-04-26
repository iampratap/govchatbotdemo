import * as fs from "fs";
import * as path from "path";

const DATA_DIR = process.env.FORMS_DATA_DIR ?? path.resolve(process.cwd(), "data");

/** File pattern: `{formId}-submittion.json` (per-form submission log). */
const SUBMITTION_SUFFIX = "-submittion.json";

export interface StoredSubmission {
  id: string;
  formId: string;
  data: Record<string, string>;
  submittedAt: string;
  /** Relative API path to download the generated summary PDF (same folder as uploads). */
  summaryPdfUrl?: string;
}

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

/** Safe form id for filenames (no path segments). */
export function assertSafeFormId(formId: string): string {
  const id = String(formId).trim();
  if (!id || !/^[a-zA-Z0-9._-]+$/.test(id)) {
    throw new Error("Invalid formId: use only letters, numbers, dot, underscore, hyphen");
  }
  return id;
}

function submissionFilePath(formId: string): string {
  return path.join(DATA_DIR, `${assertSafeFormId(formId)}${SUBMITTION_SUFFIX}`);
}

function readSubmissionsFromFile(filePath: string): StoredSubmission[] {
  if (!fs.existsSync(filePath)) return [];
  try {
    const raw = fs.readFileSync(filePath, "utf-8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeSubmissionsToFile(filePath: string, list: StoredSubmission[]): void {
  ensureDataDir();
  fs.writeFileSync(filePath, JSON.stringify(list, null, 2), "utf-8");
}

/** Add a form submission to `{formId}-submittion.json`. Returns the stored submission. */
export function addSubmission(formId: string, data: Record<string, string>): StoredSubmission {
  const safeId = assertSafeFormId(formId);
  const filePath = submissionFilePath(safeId);
  const list = readSubmissionsFromFile(filePath);
  const id = `sub-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  const submission: StoredSubmission = {
    id,
    formId: safeId,
    data,
    submittedAt: new Date().toISOString(),
  };
  list.push(submission);
  writeSubmissionsToFile(filePath, list);
  return submission;
}

/** Get submissions for one form, or all forms if formId is omitted (merges every `*-submittion.json`). */
export function getSubmissions(formId?: string): StoredSubmission[] {
  ensureDataDir();
  if (formId) {
    return readSubmissionsFromFile(submissionFilePath(formId));
  }
  const merged: StoredSubmission[] = [];
  if (!fs.existsSync(DATA_DIR)) return merged;
  for (const name of fs.readdirSync(DATA_DIR)) {
    if (!name.endsWith(SUBMITTION_SUFFIX)) continue;
    const filePath = path.join(DATA_DIR, name);
    if (!fs.statSync(filePath).isFile()) continue;
    merged.push(...readSubmissionsFromFile(filePath));
  }
  merged.sort((a, b) => a.submittedAt.localeCompare(b.submittedAt));
  return merged;
}

/** Patch a submission after creation (e.g. attach summary PDF link). */
export function updateSubmissionMeta(
  formId: string,
  submissionId: string,
  meta: { summaryPdfUrl?: string }
): void {
  const safeId = assertSafeFormId(formId);
  const filePath = submissionFilePath(safeId);
  const list = readSubmissionsFromFile(filePath);
  const idx = list.findIndex((s) => s.id === submissionId);
  if (idx === -1) throw new Error(`Submission ${submissionId} not found`);
  list[idx] = { ...list[idx], ...meta };
  writeSubmissionsToFile(filePath, list);
}
