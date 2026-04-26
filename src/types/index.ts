/** Single FAQ entry: question and answer (markdown allowed, may include links). */
export interface FaqEntry {
  id: string;
  question: string;
  answer: string;
}

/** Chat message in history. */
export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
  timestamp?: string;
  /**
   * Optional bubble title in the UI. When set (e.g. form flow), overrides defaults
   * like "Your question" / "Answer". User: often the form question answered; assistant: e.g. "Question".
   */
  bubbleLabel?: string;
}

/** Chat session: id, messages, optional user identifier, optional form-filling state. */
export interface ChatSession {
  sessionId: string;
  userId?: string;
  ip?: string;
  messages: ChatMessage[];
  createdAt: string;
  updatedAt: string;
  /** Set when bot asked an offer (e.g. "Would you like to register?") so next "yes" can start the form. */
  offeredFormId?: string;
  /** When user is filling a form via chat: which form and which step. */
  formState?: FormState;
}

/** In-progress form filling: form id, current field index, collected data. */
export interface FormState {
  formId: string;
  stepIndex: number;
  data: Record<string, string>;
}

/** Validation rules for a form field (from form definition JSON). */
export interface FieldValidation {
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  required?: boolean;
  /** Allowed MIME types for `type: "file"` (e.g. application/pdf, image/jpeg). */
  fileType?: string[];
}

/** Declarative AND rules (evaluated after type checks). Use for multiple conditions. */
export type FormFieldRule =
  | { op: "eqField"; field: string; message?: string }
  | { op: "eqValue"; value: string; message?: string };

/**
 * Show this field only when the condition matches collected `data`.
 * Boolean answers are stored as "true" / "false". Comparisons are case-insensitive for non-boolean values.
 */
export type FieldWhenCondition =
  | { field: string; equals: string }
  | { field: string; notEquals: string }
  | { all: FieldWhenCondition[] }
  | { any: FieldWhenCondition[] };

/** Single field in a form definition. */
export interface FormFieldDef {
  key: string;
  label: string;
  type: "text" | "email" | "tel" | "number" | "date" | "boolean" | "password" | "file";
  /** If set, this question is asked only when `when` matches current answers. */
  when?: FieldWhenCondition;
  required?: boolean;
  validation?: FieldValidation;
  /** Shorthand: trimmed value must equal collected `data[field]` (e.g. confirm password). */
  mustEqualField?: string;
  /** Shorthand: trimmed value must equal this string (e.g. demo OTP). Prefer real verify in production. */
  mustEqualValue?: string;
  /** Additional AND rules (cross-field or literal). */
  rules?: FormFieldRule[];
  /**
   * Optional remote verification: POST (or GET) with JSON body
   * `{ formId, fieldKey, value, data }`. Expect `{ ok: true }` or `{ ok: false, error?: string }`.
   * Use absolute URL or path starting with `/` (resolved with APP_ORIGIN or http://127.0.0.1:PORT).
   */
  verify?: {
    url: string;
    method?: "POST" | "GET";
    headers?: Record<string, string>;
  };
  /** Quick-reply chips for this field while filling the form (chat UI). */
  suggestions?: string[];
}

/** Form definition (from forms/*.json). */
export interface FormDefinition {
  id: string;
  name: string;
  submitUrl: string;
  submitMethod?: "POST" | "PUT";
  /** Phrases that start this form when user says them (e.g. "register", "i would like to register"). */
  triggerPhrases: string[];
  /** Optional question bot can ask to offer the form (e.g. "Would you like to register?"). */
  offerQuestion?: string;
  /** Alternative: list of offer phrases; if reply contains any, set offeredFormId. */
  offerQuestions?: string[];
  fields: FormFieldDef[];
}
