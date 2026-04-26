import * as fs from "fs";
import * as path from "path";
import { Router, Request, Response } from "express";
import multer, { MulterError } from "multer";
import { getSubmissions, assertSafeFormId } from "../services/formSubmissionStore";
import { getFormById, validateFieldValue, fieldApplies } from "../services/formService";
import { saveStagedFile, MAX_UPLOAD_BYTES, getSubmissionUploadDir } from "../services/formUploadService";
import { finalizeFormSubmission } from "../services/formSubmissionFinalize";
import { SUBMISSION_SUMMARY_FILENAME } from "../services/formPdfService";

const router = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES },
});

/** POST /api/forms/submit - Store a form submission. Body: { formId, data }. */
router.post("/submit", async (req: Request, res: Response) => {
  try {
    const { formId, data } = req.body;
    if (!formId || typeof data !== "object" || data === null) {
      return res.status(400).json({ error: "formId and data (object) are required" });
    }
    const payload: Record<string, string> = {};
    for (const [k, v] of Object.entries(data as Record<string, unknown>)) {
      payload[k] = v == null ? "" : String(v);
    }
    const submission = await finalizeFormSubmission(String(formId), payload);
    res.status(201).json({
      ok: true,
      id: submission.id,
      submittedAt: submission.submittedAt,
      summaryPdfUrl: submission.summaryPdfUrl,
    });
  } catch (err) {
    res.status(500).json({ error: String(err) });
  }
});

/** GET /api/forms/submission-summary/:formId/:submissionId — download generated summary PDF. */
router.get("/submission-summary/:formId/:submissionId", (req: Request, res: Response) => {
  try {
    const formId = assertSafeFormId(decodeURIComponent(req.params.formId));
    const submissionId = decodeURIComponent(req.params.submissionId);
    const dir = getSubmissionUploadDir(formId, submissionId);
    const filePath = path.join(dir, SUBMISSION_SUMMARY_FILENAME);
    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ error: "Summary PDF not found" });
    }
    const downloadName = `submission-${submissionId}-summary.pdf`;
    res.download(filePath, downloadName);
  } catch (err) {
    res.status(400).json({ error: String(err) });
  }
});

/** GET /api/forms/submissions - List stored submissions. Query: formId (optional). */
router.get("/submissions", (req: Request, res: Response) => {
  try {
    const formId = req.query.formId as string | undefined;
    const list = getSubmissions(formId);
    res.json({ submissions: list });
  } catch (err) {
    res.status(500).json({ error: String(err) });
  }
});

/**
 * POST /api/forms/upload — Stage a file for the current chat form step.
 * Multipart: formId, sessionId (chat sessionId), fieldKey, file field name `document`.
 */
router.post(
  "/upload",
  (req: Request, res: Response, next) => {
    upload.single("document")(req, res, (err: unknown) => {
      if (err instanceof MulterError && err.code === "LIMIT_FILE_SIZE") {
        return res.status(400).json({ error: "File too large (max 15 MB)." });
      }
      if (err) return res.status(400).json({ error: String((err as Error).message || err) });
      next();
    });
  },
  (req: Request, res: Response) => {
  try {
    const { formId, sessionId, fieldKey } = req.body ?? {};
    if (!formId || !sessionId || !fieldKey) {
      return res.status(400).json({ error: "formId, sessionId, and fieldKey are required" });
    }
    if (!req.file?.buffer) {
      return res.status(400).json({ error: "document file is required" });
    }
    const form = getFormById(String(formId));
    if (!form) {
      return res.status(404).json({ error: "Form not found" });
    }
    const field = form.fields.find((f) => f.key === String(fieldKey));
    if (!field || field.type !== "file") {
      return res.status(400).json({ error: "Invalid or non-file field" });
    }
    const allowed = field.validation?.fileType?.length
      ? field.validation.fileType
      : ["application/pdf", "image/jpeg", "image/png"];
    const mime = (req.file.mimetype || "").toLowerCase();
    if (!allowed.some((a) => a.toLowerCase() === mime)) {
      return res.status(400).json({
        error: `File type not allowed. Use: ${allowed.join(", ")}`,
      });
    }
    const filename = saveStagedFile(
      String(formId),
      String(sessionId),
      field.key,
      req.file.originalname || "upload",
      req.file.buffer
    );
    res.status(201).json({
      ok: true,
      filename,
      message: "File uploaded. Tap Continue to proceed.",
    });
  } catch (err) {
    res.status(500).json({ error: String(err) });
  }
  }
);

/**
 * POST /api/forms/verify-field — AJAX validation using the same rules as chat.
 * Body: { formId, fieldKey, value, data, chatSessionId? }.
 */
router.post("/verify-field", async (req: Request, res: Response) => {
  try {
    const { formId, fieldKey, value, data, chatSessionId } = req.body ?? {};
    if (!formId || !fieldKey) {
      return res.status(400).json({
        ok: false,
        error: "formId and fieldKey are required",
      });
    }
    const form = getFormById(formId);
    if (!form) {
      return res.status(404).json({ ok: false, error: "Form not found" });
    }
    const field = form.fields.find((f) => f.key === fieldKey);
    if (!field) {
      return res.status(404).json({ ok: false, error: "Field not found" });
    }
    if (field.type !== "file" && (value === undefined || value === null)) {
      return res.status(400).json({
        ok: false,
        error: "value is required",
      });
    }
    const valueStr = value === undefined || value === null ? "" : typeof value === "string" ? value : String(value);
    const record =
      data && typeof data === "object" && data !== null && !Array.isArray(data)
        ? (data as Record<string, string>)
        : {};
    if (!fieldApplies(field, record)) {
      return res.status(400).json({
        ok: false,
        error: "This field does not apply to your current answers.",
      });
    }
    const result = await validateFieldValue(valueStr, field, {
      formId,
      data: record,
      skipRemoteVerify: true,
      chatSessionId: typeof chatSessionId === "string" ? chatSessionId : undefined,
    });
    if (result.error) {
      return res.status(200).json({ ok: false, error: result.error });
    }
    return res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ ok: false, error: String(err) });
  }
});

export default router;
