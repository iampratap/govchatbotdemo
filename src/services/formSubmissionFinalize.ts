import * as fs from "fs";
import * as path from "path";
import { addSubmission, updateSubmissionMeta, StoredSubmission } from "./formSubmissionStore";
import { moveStagingToSubmission, getSubmissionUploadDir } from "./formUploadService";
import { getPublicAppOrigin } from "../appOrigin";
import { generateSubmissionSummaryPdf, SUBMISSION_SUMMARY_FILENAME } from "./formPdfService";

export interface FinalizedSubmission extends StoredSubmission {
  summaryPdfUrl: string;
}

/**
 * Persist submission JSON, move staged uploads, write summary PDF next to uploads,
 * and store `summaryPdfUrl` on the submission record.
 */
export async function finalizeFormSubmission(
  formId: string,
  data: Record<string, string>,
  options?: { chatSessionId?: string }
): Promise<FinalizedSubmission> {
  const submission = addSubmission(formId, data);
  if (options?.chatSessionId) {
    moveStagingToSubmission(formId, options.chatSessionId, submission.id);
  }
  const dir = getSubmissionUploadDir(formId, submission.id);
  fs.mkdirSync(dir, { recursive: true });
  const pdfPath = path.join(dir, SUBMISSION_SUMMARY_FILENAME);
  await generateSubmissionSummaryPdf(formId, submission.id, data, pdfPath);
  const pathPart = `/api/forms/submission-summary/${encodeURIComponent(formId)}/${encodeURIComponent(submission.id)}`;
  const summaryPdfUrl = `${getPublicAppOrigin()}${pathPart}`;
  updateSubmissionMeta(formId, submission.id, { summaryPdfUrl });
  return { ...submission, summaryPdfUrl };
}
