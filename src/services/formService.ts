import * as fs from "fs";
import * as path from "path";
import {
  FormDefinition,
  FormFieldDef,
  FormFieldRule,
  FormState,
  FieldWhenCondition,
} from "../types";
import { listStagedFilesForField } from "./formUploadService";

const FORMS_DIR = process.env.FORMS_DIR ?? path.resolve(process.cwd(), "forms");

/** Load all form definitions from the forms directory (*.json). */
export function loadFormDefinitions(): FormDefinition[] {
  const definitions: FormDefinition[] = [];
  if (!fs.existsSync(FORMS_DIR)) return definitions;
  const files = fs.readdirSync(FORMS_DIR).filter((f) => f.endsWith(".json"));
  for (const file of files) {
    try {
      const filePath = path.join(FORMS_DIR, file);
      const raw = fs.readFileSync(filePath, "utf-8");
      const parsed = JSON.parse(raw) as FormDefinition;
      if (parsed.id && parsed.submitUrl && Array.isArray(parsed.fields) && Array.isArray(parsed.triggerPhrases)) {
        definitions.push(parsed);
      }
    } catch {
      // Skip invalid or unreadable form files
    }
  }
  return definitions;
}

/** Get a single form by id. */
export function getFormById(formId: string): FormDefinition | undefined {
  return loadFormDefinitions().find((f) => f.id === formId);
}

/** Normalize yes/no style input to compare with stored boolean "true"/"false". */
function normalizeBoolish(value: string): string {
  const s = value.trim().toLowerCase();
  if (["yes", "y", "true", "1"].includes(s)) return "true";
  if (["no", "n", "false", "0"].includes(s)) return "false";
  return value.trim();
}

/** True if `field` should be shown given current answers (no `when` => always). */
export function fieldApplies(field: FormFieldDef, data: Record<string, string>): boolean {
  if (!field.when) return true;
  return evaluateWhen(field.when, data);
}

function evaluateWhen(w: FieldWhenCondition, data: Record<string, string>): boolean {
  if ("all" in w && Array.isArray(w.all)) {
    return w.all.every((c) => evaluateWhen(c, data));
  }
  if ("any" in w && Array.isArray(w.any)) {
    return w.any.some((c) => evaluateWhen(c, data));
  }
  if ("equals" in w) {
    const raw = (data[w.field] ?? "").trim();
    const target = w.equals.trim();
    if (target === "true" || target === "false") {
      return normalizeBoolish(raw) === target;
    }
    return raw.toLowerCase() === target.toLowerCase();
  }
  if ("notEquals" in w) {
    const raw = (data[w.field] ?? "").trim();
    const target = w.notEquals.trim();
    if (target === "true" || target === "false") {
      return normalizeBoolish(raw) !== target;
    }
    return raw.toLowerCase() !== target.toLowerCase();
  }
  return true;
}

/**
 * Index of the next field to ask: from `fromIndex` onward, first that applies and has no answer yet.
 * Returns `form.fields.length` if none (form complete).
 */
export function findNextUnansweredStepIndex(
  form: FormDefinition,
  data: Record<string, string>,
  fromIndex: number
): number {
  for (let i = Math.max(0, fromIndex); i < form.fields.length; i++) {
    const f = form.fields[i];
    if (!fieldApplies(f, data)) continue;
    const v = data[f.key];
    if (v == null || v === "") return i;
  }
  return form.fields.length;
}

/**
 * Suggestion chips for the field at `stepIndex` (current question in chat).
 * Uses `field.suggestions` when set; boolean fields default to yes/no/true/false.
 */
export function getFormFieldSuggestions(
  form: FormDefinition,
  stepIndex: number,
  limit: number,
  data?: Record<string, string>,
  chatSessionId?: string
): string[] {
  const field = form.fields[stepIndex];
  if (!field) return [];
  if (data && !fieldApplies(field, data)) return [];
  const cap = Math.min(Math.max(limit, 1), 20);
  if (field.suggestions?.length) {
    return field.suggestions.slice(0, cap);
  }
  if (field.type === "file") {
    if (chatSessionId && listStagedFilesForField(form.id, chatSessionId, field.key).length > 0) {
      return ["Continue"].slice(0, cap);
    }
    return [];
  }
  if (field.type === "boolean") {
    return ["Yes", "No", "True", "False"].slice(0, cap);
  }
  return [];
}

/** Normalize user input for trigger matching: lowercase, trim. */
export function normalizeForTrigger(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, " ");
}

/** Check if user message matches any form's trigger phrases (or "yes" when form was offered). */
export function matchFormTrigger(
  userMessage: string,
  offeredFormId?: string
): FormDefinition | undefined {
  const normalized = normalizeForTrigger(userMessage);
  const forms = loadFormDefinitions();
  if (offeredFormId && (normalized === "yes" || normalized === "yes please" || normalized === "y")) {
    const form = forms.find((f) => f.id === offeredFormId);
    if (form) return form;
  }
  for (const form of forms) {
    for (const phrase of form.triggerPhrases || []) {
      if (normalized === normalizeForTrigger(phrase) || normalized.includes(normalizeForTrigger(phrase))) {
        return form;
      }
    }
  }
  return undefined;
}

/** Check if assistant reply contains a form's offer question (so we can set offeredFormId). */
export function detectOfferedForm(assistantReply: string): FormDefinition | undefined {
  const forms = loadFormDefinitions();
  const reply = assistantReply.trim().toLowerCase();
  for (const form of forms) {
    const questions = form.offerQuestions?.length
      ? form.offerQuestions
      : form.offerQuestion
        ? [form.offerQuestion]
        : [];
    for (const q of questions) {
      if (q && reply.includes(q.trim().toLowerCase())) return form;
    }
  }
  return undefined;
}

export interface ValidationResult {
  error?: string;
  /** Value to store (e.g. parsed date, or "" for optional invalid). */
  normalizedValue?: string;
}

/** Try to parse various date inputs into YYYY-MM-DD. */
function parseFlexibleDate(input: string): string | null {
  const s = input.trim();
  if (!s) return null;
  // Already YYYY-MM-DD
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (iso) {
    const [, y, m, d] = iso;
    const month = parseInt(m!, 10);
    const day = parseInt(d!, 10);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) return s;
  }
  // DD/MM/YYYY or DD-MM-YYYY
  const dmy = /^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/.exec(s);
  if (dmy) {
    const [, d, m, y] = dmy;
    return `${y}-${m!.padStart(2, "0")}-${d!.padStart(2, "0")}`;
  }
  // MM/DD/YYYY
  const mdy = /^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/.exec(s);
  if (mdy) {
    const [, m, d, y] = mdy;
    return `${y}-${m!.padStart(2, "0")}-${d!.padStart(2, "0")}`;
  }
  // Month name: Jan 15 1990, 15 Jan 1990, January 15, 1990, 15th January 1990
  const months: Record<string, string> = {
    jan: "01", january: "01", feb: "02", february: "02", mar: "03", march: "03",
    apr: "04", april: "04", may: "05", jun: "06", june: "06", jul: "07", july: "07",
    aug: "08", august: "08", sep: "09", sept: "09", september: "09", oct: "10", october: "10",
    nov: "11", november: "11", dec: "12", december: "12",
  };
  const clean = s.replace(/\b(\d+)(st|nd|rd|th)\b/gi, "$1");
  const parts = clean.split(/[\s,]+/).filter(Boolean);
  if (parts.length >= 3) {
    let year: string | null = null;
    let month: string | null = null;
    let day: string | null = null;
    for (const p of parts) {
      const lower = p.toLowerCase();
      if (months[lower]) month = months[lower];
      else if (/^\d{4}$/.test(p)) year = p;
      else if (/^\d{1,2}$/.test(p) && parseInt(p, 10) <= 31) day = p.padStart(2, "0");
    }
    if (year && month && day) return `${year}-${month}-${day}`;
  }
  return null;
}

/** True if field is name-like (key or label contains "name"). */
function isNameLikeField(field: FormFieldDef): boolean {
  const k = field.key.toLowerCase();
  const l = field.label.toLowerCase();
  return k.includes("name") || l.includes("name");
}

/** True if input looks like only numbers (digits/spaces). */
function isOnlyNumbers(s: string): boolean {
  return /^[\d\s]+$/.test(s.trim()) && s.trim().length > 0;
}

/** Strict boolean: only yes/no/y/n/true/false/1/0 (case-insensitive). */
function parseBooleanStrict(raw: string): "true" | "false" | null {
  const s = raw.trim().toLowerCase();
  if (["yes", "y", "true", "1"].includes(s)) return "true";
  if (["no", "n", "false", "0"].includes(s)) return "false";
  return null;
}

function resolveVerifyUrl(url: string): string {
  if (/^https?:\/\//i.test(url)) return url;
  const origin =
    process.env.APP_ORIGIN ??
    `http://127.0.0.1:${process.env.PORT ?? 3000}`;
  return url.startsWith("/") ? `${origin}${url}` : `${origin}/${url}`;
}

async function runRemoteVerify(
  field: FormFieldDef,
  value: string,
  ctx: { formId: string; data: Record<string, string>; skipRemoteVerify?: boolean }
): Promise<ValidationResult | null> {
  if (ctx.skipRemoteVerify) return null;
  const spec = field.verify;
  if (!spec?.url) return null;
  const method = spec.method ?? "POST";
  const payload = JSON.stringify({
    formId: ctx.formId,
    fieldKey: field.key,
    value,
    data: ctx.data,
  });
  try {
    const url = resolveVerifyUrl(spec.url);
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      ...(spec.headers ?? {}),
    };
    const res = await fetch(url, {
      method,
      headers,
      body: method === "GET" ? undefined : payload,
    });
    const text = await res.text();
    let body: { ok?: boolean; error?: string } = {};
    try {
      body = text ? JSON.parse(text) : {};
    } catch {
      return { error: "Verification service returned invalid JSON." };
    }
    if (!res.ok || body.ok !== true) {
      return { error: body.error || "Verification failed. Please check and try again." };
    }
    return null;
  } catch {
    return { error: "Could not reach verification service. Please try again later." };
  }
}

function applyRule(
  rule: FormFieldRule,
  trimmedValue: string,
  data: Record<string, string>
): ValidationResult | null {
  if (rule.op === "eqField") {
    const other = (data[rule.field] ?? "").trim();
    if (other !== trimmedValue) {
      return {
        error: rule.message || "This does not match the earlier value. Please try again.",
      };
    }
  } else if (rule.op === "eqValue") {
    if (trimmedValue !== String(rule.value).trim()) {
      return {
        error: rule.message || "The code you entered is incorrect. Please try again.",
      };
    }
  }
  return null;
}

/** Cross-field / literal rules (mustEqual*, rules[], optional remote verify). */
async function applyDeclarativeRules(
  trimmedValue: string,
  field: FormFieldDef,
  ctx: { formId: string; data: Record<string, string>; skipRemoteVerify?: boolean }
): Promise<ValidationResult | null> {
  if (field.mustEqualField) {
    const r = applyRule(
      { op: "eqField", field: field.mustEqualField },
      trimmedValue,
      ctx.data
    );
    if (r) return r;
  }
  if (field.mustEqualValue != null) {
    const r = applyRule({ op: "eqValue", value: field.mustEqualValue }, trimmedValue, ctx.data);
    if (r) return r;
  }
  for (const rule of field.rules ?? []) {
    const r = applyRule(rule, trimmedValue, ctx.data);
    if (r) return r;
  }
  return await runRemoteVerify(field, trimmedValue, ctx);
}

export interface ValidateFieldContext {
  formId: string;
  /** Already-submitted field values (excludes the field currently being validated). */
  data: Record<string, string>;
  /** When true, skip `field.verify` HTTP calls (e.g. internal `/api/forms/verify-field` handler). */
  skipRemoteVerify?: boolean;
  /** Chat session id — required to validate `file` fields (staged uploads). */
  chatSessionId?: string;
}

/**
 * Validate a single field value. Returns { error } if invalid, or { normalizedValue } to store.
 * Pass context when using mustEqualField, rules, or verify.
 */
export async function validateFieldValue(
  value: string,
  field: FormFieldDef,
  context?: ValidateFieldContext
): Promise<ValidationResult> {
  const v = value.trim();
  const ctx = context ?? { formId: "", data: {} };

  if (field.type === "file") {
    const sid = ctx.chatSessionId;
    if (!sid) {
      return { error: "File upload requires an active chat session." };
    }
    const staged = listStagedFilesForField(ctx.formId, sid, field.key);
    if (staged.length > 0) {
      return { normalizedValue: staged.join(", ") };
    }
    if (!field.required) {
      return { normalizedValue: "" };
    }
    return {
      error:
        "Please use **Upload document** to choose a PDF or image, then tap **Continue**.",
    };
  }

  if (field.required && !v) return { error: `Please provide ${field.label.toLowerCase()}` };
  if (!v) return { normalizedValue: "" }; // optional and empty is ok

  const val = field.validation || {};
  if (val.minLength != null && v.length < val.minLength) {
    return { error: `Please enter at least ${val.minLength} characters.` };
  }
  if (val.maxLength != null && v.length > val.maxLength) {
    return { error: `Please enter at most ${val.maxLength} characters.` };
  }
  if (val.pattern) {
    try {
      const re = new RegExp(val.pattern);
      if (!re.test(v)) return { error: "Invalid format. Please try again." };
    } catch {
      // ignore invalid pattern
    }
  }

  let normalizedValue: string | undefined;

  switch (field.type) {
    case "boolean": {
      const b = parseBooleanStrict(v);
      if (b === null) {
        return {
          error:
            'Please answer with "yes" or "no" (or "true" / "false").',
        };
      }
      normalizedValue = b;
      break;
    }
    case "text": {
      if (isNameLikeField(field) && isOnlyNumbers(v)) {
        return { error: "Please enter a name, not numbers." };
      }
      normalizedValue = v;
      break;
    }
    case "password": {
      normalizedValue = v;
      break;
    }
    case "email": {
      const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRe.test(v)) return { error: "Please enter a valid email address." };
      normalizedValue = v;
      break;
    }
    case "tel": {
      const telRe = /^[\d\s\-+()]+$/;
      if (!telRe.test(v)) {
        if (field.required) return { error: "Please enter a valid phone number." };
        return { normalizedValue: "" }; // optional: ignore invalid
      }
      normalizedValue = v;
      break;
    }
    case "number": {
      if (Number.isNaN(Number(v))) return { error: "Please enter a valid number." };
      normalizedValue = v;
      break;
    }
    case "date": {
      const parsed = parseFlexibleDate(v);
      if (parsed) normalizedValue = parsed;
      else if (field.required) {
        return { error: "Please enter a valid date (e.g. 15 Jan 1990 or 1990-01-15)." };
      } else return { normalizedValue: "" };
      break;
    }
    default:
      normalizedValue = v;
      break;
  }

  const ruleErr = await applyDeclarativeRules(normalizedValue!, field, ctx);
  if (ruleErr) return ruleErr;

  return { normalizedValue: normalizedValue! };
}

/** Get the next question for the current form state, or null if form is complete. */
export function getNextFormQuestion(form: FormDefinition, state: FormState): string | null {
  const i = findNextUnansweredStepIndex(form, state.data, 0);
  if (i >= form.fields.length) return null;
  return form.fields[i].label;
}

/** Submit collected form data to the form's submitUrl. Returns success message or throws. */
export async function submitForm(
  form: FormDefinition,
  data: Record<string, string>,
  meta?: { chatSessionId?: string }
): Promise<string> {
  const method = form.submitMethod ?? "POST";
  const payload: Record<string, string> = { ...data };
  if (meta?.chatSessionId) {
    payload._sessionId = meta.chatSessionId;
  }
  const res = await fetch(form.submitUrl, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const text = await res.text();
  let body: { message?: string; summaryPdfUrl?: string } = {};
  try {
    body = text ? (JSON.parse(text) as typeof body) : {};
  } catch {
    /* non-JSON body */
  }
  if (!res.ok) {
    throw new Error(`Form submission failed (${res.status}): ${text || res.statusText}`);
  }
  const thankYou =
    body.message || `Thank you. Your ${form.name} has been submitted successfully.`;
  if (body.summaryPdfUrl) {
    return `${thankYou}\n\n[Download your submission summary (PDF)](${body.summaryPdfUrl})`;
  }
  return thankYou;
}
