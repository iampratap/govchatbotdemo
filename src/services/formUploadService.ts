import * as fs from "fs";
import * as path from "path";
import { assertSafeFormId } from "./formSubmissionStore";

const DATA_DIR = process.env.FORMS_DATA_DIR ?? path.resolve(process.cwd(), "data");

export const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;

/** Safe folder name derived from chat session or submission id. */
export function sanitizePathSegment(id: string): string {
  return String(id)
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, "_")
    .slice(0, 128);
}

/** Staging folder: same `data/` root as submittion files — `data/{formId}-uploads/staging/{session}/` */
export function getStagingUploadDir(formId: string, chatSessionId: string): string {
  return path.join(
    DATA_DIR,
    `${assertSafeFormId(formId)}-uploads`,
    "staging",
    sanitizePathSegment(chatSessionId)
  );
}

/** Final folder after submission: `data/{formId}-uploads/{submissionId}/` */
export function getSubmissionUploadDir(formId: string, submissionId: string): string {
  return path.join(
    DATA_DIR,
    `${assertSafeFormId(formId)}-uploads`,
    sanitizePathSegment(submissionId)
  );
}

function ensureDir(dir: string): void {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

/** Sanitize original filename for disk storage. */
export function safeBasename(name: string): string {
  const base = path.basename(name).replace(/[^a-zA-Z0-9._-]+/g, "_");
  return base.length > 0 ? base.slice(0, 120) : "file";
}

/** List staged files for one field (prefix `fieldKey_`). */
export function listStagedFilesForField(
  formId: string,
  chatSessionId: string,
  fieldKey: string
): string[] {
  const dir = getStagingUploadDir(formId, chatSessionId);
  if (!fs.existsSync(dir)) return [];
  const prefix = `${fieldKey}_`;
  return fs
    .readdirSync(dir)
    .filter((f) => f.startsWith(prefix) && fs.statSync(path.join(dir, f)).isFile())
    .sort();
}

/** Write uploaded buffer to staging; replaces prior staged files for same field. */
export function saveStagedFile(
  formId: string,
  chatSessionId: string,
  fieldKey: string,
  originalName: string,
  buffer: Buffer
): string {
  const dir = getStagingUploadDir(formId, chatSessionId);
  ensureDir(dir);
  for (const existing of listStagedFilesForField(formId, chatSessionId, fieldKey)) {
    fs.unlinkSync(path.join(dir, existing));
  }
  const safe = safeBasename(originalName);
  const filename = `${fieldKey}_${Date.now()}_${safe}`;
  const dest = path.join(dir, filename);
  fs.writeFileSync(dest, buffer);
  return filename;
}

/** Move all files from session staging into submission subfolder; remove staging dir. */
export function moveStagingToSubmission(
  formId: string,
  chatSessionId: string,
  submissionId: string
): void {
  const src = getStagingUploadDir(formId, chatSessionId);
  if (!fs.existsSync(src)) return;
  const dest = getSubmissionUploadDir(formId, submissionId);
  ensureDir(dest);
  for (const name of fs.readdirSync(src)) {
    const from = path.join(src, name);
    if (!fs.statSync(from).isFile()) continue;
    fs.renameSync(from, path.join(dest, name));
  }
  fs.rmSync(src, { recursive: true });
}
