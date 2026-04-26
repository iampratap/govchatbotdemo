import * as fs from "fs";
import { finished } from "stream/promises";
import PDFDocument from "pdfkit";
import { getFormById } from "./formService";

export const SUBMISSION_SUMMARY_FILENAME = "submission-summary.pdf";

/**
 * Write a human-readable PDF of submission data into `outputPath`.
 * Field order follows the form definition when available.
 */
export async function generateSubmissionSummaryPdf(
  formId: string,
  submissionId: string,
  data: Record<string, string>,
  outputPath: string
): Promise<void> {
  const form = getFormById(formId);
  const labelByKey: Record<string, string> = {};
  if (form) {
    for (const f of form.fields) {
      labelByKey[f.key] = f.label;
    }
  }

  const orderedKeys: string[] = [];
  if (form) {
    for (const f of form.fields) {
      if (Object.prototype.hasOwnProperty.call(data, f.key) && !orderedKeys.includes(f.key)) {
        orderedKeys.push(f.key);
      }
    }
  }
  for (const k of Object.keys(data)) {
    if (!orderedKeys.includes(k)) orderedKeys.push(k);
  }

  const doc = new PDFDocument({ margin: 50, size: "A4" });
  const stream = fs.createWriteStream(outputPath);
  doc.pipe(stream);

  doc.fontSize(16).font("Helvetica-Bold").text(form?.name ?? formId, { underline: true });
  doc.moveDown(0.75);
  doc.fontSize(9).font("Helvetica");
  doc.text(`Submission ID: ${submissionId}`);
  doc.text(`Generated: ${new Date().toISOString()}`);
  doc.moveDown();

  doc.fontSize(10);
  for (const key of orderedKeys) {
    const label = labelByKey[key] || key;
    const val = data[key] ?? "";
    doc.font("Helvetica-Bold").text(`${label}`, { continued: false });
    doc.font("Helvetica").text(val.trim() ? val : "—", { width: 495, align: "left" });
    doc.moveDown(0.65);
  }

  doc.end();
  await finished(stream);
}
