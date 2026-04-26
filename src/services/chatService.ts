import { ChatOllama } from "@langchain/ollama";
import { HumanMessage, SystemMessage, AIMessage } from "@langchain/core/messages";
import { getFaqContextText, getAllFaqEntries } from "./faqService";
import {
  getFormById,
  getFormFieldSuggestions,
  loadFormDefinitions,
  matchFormTrigger,
  detectOfferedForm,
  validateFieldValue,
  findNextUnansweredStepIndex,
  submitForm,
  fieldApplies,
} from "./formService";
import { ChatSession, ChatMessage } from "../types";

/** Ollama base URL (default local). Override with OLLAMA_BASE_URL. */
const OLLAMA_BASE_URL = process.env.OLLAMA_BASE_URL ?? "http://localhost:11434";
const OLLAMA_MODEL = process.env.OLLAMA_MODEL ?? "gemma3:1b";

/** Exact message returned when the question is outside FAQ (no LLM answer). */
export const OUT_OF_FAQ_REPLY =
  "I can only answer questions based on our FAQ. I don't have an answer to that. Please check the FAQ list or ask something related to the topics we cover.";

/** Escape HTML entities so output is safe for innerHTML. */
function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Convert reply text to HTML: markdown links -> <a>, lists/steps -> <ul>/<ol><li>.
 * Safe for use in innerHTML (only allowed tags are produced by this function).
 */
export function formatReplyToHtml(text: string): string {
  if (!text || typeof text !== "string") return "";
  // 1) Escape entire string first so we don't inject script; then links and list content are safe.
  let out = escapeHtml(text);
  // 2) Replace markdown links [label](url). Only allow http(s) URLs. Label and url are already escaped.
  out = out.replace(/\[([^\]]*)\]\(([^)]*)\)/g, (_, label, url) => {
    const u = url.trim();
    if (!/^https?:\/\//i.test(u)) return `[${label}](${url})`;
    return `<a href="${u}" target="_blank" rel="noopener noreferrer">${label}</a>`;
  });
  // 3) Split into lines and convert list/steps blocks to HTML lists
  const lines = out.split(/\n/);
  const result: string[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const ulMatch = line.match(/^\s*[-*]\s+(.*)$/);
    const olMatch = line.match(/^\s*(\d+)\.\s+(.*)$/);
    const stepMatch = line.match(/^\s*Step\s+\d+[.:]\s*(.*)$/i);
    if (ulMatch) {
      const items: string[] = [];
      while (i < lines.length && lines[i].match(/^\s*[-*]\s+/)) {
        items.push(lines[i].replace(/^\s*[-*]\s+/, "").trim());
        i++;
      }
      result.push("<ul>", ...items.map((item) => `<li>${item}</li>`), "</ul>");
      continue;
    }
    if (olMatch || stepMatch) {
      const items: string[] = [];
      while (i < lines.length && (lines[i].match(/^\s*\d+\.\s+/) || lines[i].match(/^\s*Step\s+\d+[.:]\s*/i))) {
        items.push(lines[i].replace(/^\s*\d+\.\s+/, "").replace(/^\s*Step\s+\d+[.:]\s*/i, "").trim());
        i++;
      }
      result.push("<ol>", ...items.map((item) => `<li>${item}</li>`), "</ol>");
      continue;
    }
    result.push(line);
    i++;
  }
  return result.join("\n");
}

const SYSTEM_PROMPT_BASE = `You are a FAQ-only chatbot. You must answer ONLY using the FAQ content below. You must NOT use any other knowledge.

STRICT RULES:
- Your ONLY source of information is the FAQ content below. Nothing else.
- If the answer is not clearly stated in the FAQ content, you must NOT answer. (You will not be asked to answer unless the question was already confirmed as answerable from this FAQ.)
- Keep responses concise. Preserve markdown and links from the FAQ when relevant.
- When the answer has a list or steps, use markdown: lines starting with "- " or "1. " (or "Step 1.", "Step 2.", etc.). For external links use markdown: [link text](https://...).
- Use conversation context only to clarify which FAQ part applies; do not add information from outside the FAQ.

FAQ CONTENT:
`;

/** In-memory store: sessionId -> ChatSession */
const sessions = new Map<string, ChatSession>();

/** Create a unique session id from IP or userId. */
export function createSessionId(ip?: string, userId?: string): string {
  const part = (userId || ip || `anon-${Date.now()}`).trim();
  return `session-${part}-${Date.now()}`;
}

/** Initialize a new chat session. Returns sessionId. */
export function initChat(ip?: string, userId?: string): ChatSession {
  const sessionId = createSessionId(ip, userId);
  const now = new Date().toISOString();
  const session: ChatSession = {
    sessionId,
    userId: userId?.trim() || undefined,
    ip: ip?.trim() || undefined,
    messages: [],
    createdAt: now,
    updatedAt: now,
  };
  sessions.set(sessionId, session);
  return session;
}

/** End (delete) a chat session. Returns true if it existed. */
export function endChat(sessionId: string): boolean {
  return sessions.delete(sessionId);
}

/** Get session by id, or undefined. */
export function getSession(sessionId: string): ChatSession | undefined {
  return sessions.get(sessionId);
}

/** Get chat history for a session. */
export function getChatHistory(sessionId: string): ChatMessage[] {
  const session = sessions.get(sessionId);
  return session ? [...session.messages] : [];
}

/** Append a message to session and update timestamp. */
function appendMessage(
  sessionId: string,
  role: "user" | "assistant",
  content: string,
  bubbleLabel?: string
): void {
  const session = sessions.get(sessionId);
  if (!session) return;
  const msg: ChatMessage = {
    role,
    content,
    timestamp: new Date().toISOString(),
    ...(bubbleLabel !== undefined && bubbleLabel !== "" ? { bubbleLabel } : {}),
  };
  session.messages.push(msg);
  session.updatedAt = new Date().toISOString();
}

const FORM_QUESTION_BUBBLE = "Question";

/** API payload after sending a chat message. */
export interface ChatSendResult {
  reply: string;
  /** Label for the user bubble just stored (form: the question that was answered). */
  userBubbleLabel?: string;
  /** Label for the assistant `reply` bubble (form prompts: "Question"). */
  assistantBubbleLabel?: string;
}

/** Build LangChain messages from session history + new user message. */
function buildMessages(
  history: ChatMessage[],
  userContent: string
): (HumanMessage | AIMessage | SystemMessage)[] {
  const faqContext = getFaqContextText();
  const systemContent = SYSTEM_PROMPT_BASE + (faqContext || "(FAQ is empty.)");
  const msgs: (HumanMessage | AIMessage | SystemMessage)[] = [
    new SystemMessage(systemContent),
  ];
  for (const m of history) {
    if (m.role === "user") msgs.push(new HumanMessage(m.content));
    else msgs.push(new AIMessage(m.content));
  }
  msgs.push(new HumanMessage(userContent));
  return msgs;
}

/** Guard: ask the model if the user question is answerable from the FAQ. Returns true only if FAQ has content and model says YES. */
async function isQuestionAnswerableFromFaq(
  userQuestion: string,
  faqContext: string
): Promise<boolean> {
  if (!faqContext || faqContext.includes("(FAQ is empty.)")) return false;
  const model = new ChatOllama({
    baseUrl: OLLAMA_BASE_URL,
    model: OLLAMA_MODEL,
    temperature: 0,
  });
  const system = `You are a strict classifier. Your ONLY job is to decide if the user's question can be answered using ONLY the FAQ text provided.
FAQ text (your only source):
---
${faqContext}
---
User question: "${userQuestion}"
Can the user's question be answered using ONLY the FAQ text above? Reply with exactly one word: YES or NO.`;
  const response = await model.invoke([new SystemMessage(system), new HumanMessage("Is it answerable from the FAQ? Reply YES or NO only.")]);
  const text = (typeof response.content === "string" ? response.content : String(response.content)).trim().toUpperCase();
  return text.startsWith("YES");
}

/** Normalize for cancel/skip detection. */
function normalizeMessage(text: string): string {
  return text.trim().toLowerCase();
}

type FormFlowReply = Pick<ChatSendResult, "reply" | "assistantBubbleLabel">;

/** Handle form-filling flow: validate answer, store, ask next or submit. Returns reply or null if not in form flow. */
async function handleFormFlow(
  sessionId: string,
  userContent: string
): Promise<FormFlowReply | null> {
  const session = sessions.get(sessionId);
  if (!session?.formState) return null;

  const form = getFormById(session.formState.formId);
  if (!form) {
    session.formState = undefined;
    return null;
  }

  const normalized = normalizeMessage(userContent);
  if (normalized === "cancel" || normalized === "nevermind" || normalized === "stop") {
    session.formState = undefined;
    const msg = "Form cancelled. You can start again anytime by saying you'd like to register.";
    appendMessage(sessionId, "assistant", msg);
    return { reply: formatReplyToHtml(msg) };
  }

  const fields = form.fields;
  const data = session.formState.data;

  let stepIndex = findNextUnansweredStepIndex(form, data, 0);
  session.formState.stepIndex = stepIndex;

  if (stepIndex >= fields.length) {
    try {
      const successMsg = await submitForm(form, session.formState.data, {
        chatSessionId: sessionId,
      });
      session.formState = undefined;
      appendMessage(sessionId, "assistant", successMsg);
      return { reply: formatReplyToHtml(successMsg) };
    } catch (err) {
      const errMsg = `Sorry, we couldn't submit the form right now. Please try again later. (${err instanceof Error ? err.message : String(err)})`;
      appendMessage(sessionId, "assistant", errMsg);
      return { reply: formatReplyToHtml(errMsg) };
    }
  }

  const field = fields[stepIndex];
  const result = await validateFieldValue(userContent, field, {
    formId: form.id,
    data,
    chatSessionId: sessionId,
  });
  if (result.error) {
    const askAgain = `${result.error} ${field.label}`;
    appendMessage(sessionId, "assistant", askAgain, FORM_QUESTION_BUBBLE);
    return { reply: formatReplyToHtml(askAgain), assistantBubbleLabel: FORM_QUESTION_BUBBLE };
  }

  const valueToStore = result.normalizedValue !== undefined ? result.normalizedValue : userContent.trim();
  session.formState.data[field.key] = valueToStore;

  const nextIdx = findNextUnansweredStepIndex(form, session.formState.data, 0);
  session.formState.stepIndex = nextIdx;

  if (nextIdx >= fields.length) {
    try {
      const successMsg = await submitForm(form, session.formState.data, {
        chatSessionId: sessionId,
      });
      session.formState = undefined;
      appendMessage(sessionId, "assistant", successMsg);
      return { reply: formatReplyToHtml(successMsg) };
    } catch (err) {
      const errMsg = `Sorry, we couldn't submit the form right now. Please try again later. (${err instanceof Error ? err.message : String(err)})`;
      appendMessage(sessionId, "assistant", errMsg);
      return { reply: formatReplyToHtml(errMsg) };
    }
  }

  const nextQuestion = fields[nextIdx].label;
  appendMessage(sessionId, "assistant", nextQuestion, FORM_QUESTION_BUBBLE);
  return { reply: formatReplyToHtml(nextQuestion), assistantBubbleLabel: FORM_QUESTION_BUBBLE };
}

/** Start a form: set formState and return the first question. */
function startForm(sessionId: string, formId: string): ChatSendResult {
  const form = getFormById(formId);
  if (!form) throw new Error("Form not found");
  const session = sessions.get(sessionId);
  if (!session) throw new Error("Session not found");

  const emptyData: Record<string, string> = {};
  const stepIndex = findNextUnansweredStepIndex(form, emptyData, 0);
  session.formState = { formId, stepIndex, data: emptyData };
  session.offeredFormId = undefined;
  const firstQuestion =
    stepIndex < form.fields.length ? form.fields[stepIndex].label : "Let's get started.";
  appendMessage(sessionId, "assistant", firstQuestion, FORM_QUESTION_BUBBLE);
  return {
    reply: formatReplyToHtml(firstQuestion),
    assistantBubbleLabel: FORM_QUESTION_BUBBLE,
  };
}

/** Send user message, get assistant reply, persist both. Handles form flow and FAQ. */
export async function sendMessage(
  sessionId: string,
  userContent: string
): Promise<ChatSendResult> {
  const session = sessions.get(sessionId);
  if (!session) throw new Error("Session not found");

  let userBubbleLabel: string | undefined;
  if (session.formState) {
    const form = getFormById(session.formState.formId);
    if (form) {
      const idx = findNextUnansweredStepIndex(form, session.formState.data, 0);
      if (idx < form.fields.length) {
        userBubbleLabel = form.fields[idx].label;
      }
    }
  }

  appendMessage(sessionId, "user", userContent, userBubbleLabel);

  // 1) If currently filling a form, handle as form answer (validate, next question, or submit).
  const formReply = await handleFormFlow(sessionId, userContent);
  if (formReply !== null) {
    return { ...formReply, userBubbleLabel };
  }

  // 2) If user said "yes" after we offered a form, or said a trigger phrase, start that form.
  const matchedForm = matchFormTrigger(userContent, session.offeredFormId);
  if (matchedForm) {
    return { ...startForm(sessionId, matchedForm.id), userBubbleLabel };
  }

  const faqContext = getFaqContextText();
  const faqText = faqContext && !faqContext.includes("(FAQ is empty.)") ? faqContext : "";

  // 3) FAQ: only answer if question is answerable from FAQ.
  const answerable = await isQuestionAnswerableFromFaq(userContent, faqText || "(FAQ is empty.)");
  if (!answerable) {
    appendMessage(sessionId, "assistant", OUT_OF_FAQ_REPLY);
    return { reply: formatReplyToHtml(OUT_OF_FAQ_REPLY), userBubbleLabel };
  }

  const model = new ChatOllama({
    baseUrl: OLLAMA_BASE_URL,
    model: OLLAMA_MODEL,
    temperature: 0.2,
  });

  const messages = buildMessages(session.messages.slice(0, -1), userContent);
  const response = await model.invoke(messages);
  const reply = typeof response.content === "string" ? response.content : String(response.content);

  appendMessage(sessionId, "assistant", reply);

  // 4) If the reply contains an offer question (e.g. "Would you like to register?"), set offeredFormId.
  const offeredForm = detectOfferedForm(reply);
  if (offeredForm) session.offeredFormId = offeredForm.id;

  return { reply: formatReplyToHtml(reply), userBubbleLabel };
}

/** Current form field (for UI: file upload, etc.). */
export interface CurrentFieldInfo {
  formId: string;
  key: string;
  type: string;
  label: string;
  fileTypes?: string[];
}

export interface SuggestQuestionsResult {
  suggestions: string[];
  /** True while the user is filling a form — chips are only for the current field (no FAQ/triggers). */
  formFlow: boolean;
  /** Set during form flow so the client can show file upload, etc. */
  currentField?: CurrentFieldInfo;
}

/** FAQ + form triggers when idle; field-specific chips only during form flow. */
export function suggestQuestions(sessionId: string, limit: number = 5): SuggestQuestionsResult {
  if (sessionId) {
    const session = getSession(sessionId);
    if (session?.formState) {
      const form = getFormById(session.formState.formId);
      if (form) {
        const stepIndex = findNextUnansweredStepIndex(
          form,
          session.formState.data,
          0
        );
        const suggestions = getFormFieldSuggestions(
          form,
          stepIndex,
          limit,
          session.formState.data,
          sessionId
        );
        const field = form.fields[stepIndex];
        let currentField: CurrentFieldInfo | undefined;
        if (field && fieldApplies(field, session.formState.data)) {
          currentField = {
            formId: form.id,
            key: field.key,
            type: field.type,
            label: field.label,
            ...(field.type === "file" && field.validation?.fileType?.length
              ? { fileTypes: field.validation.fileType }
              : {}),
          };
        }
        return { suggestions, formFlow: true, currentField };
      }
    }
  }

  const entries = getAllFaqEntries();
  let questions = entries.map((e) => e.question);
  const forms = loadFormDefinitions();
  for (const form of forms) {
    if (form.triggerPhrases?.length) {
      questions = questions.concat(
        form.triggerPhrases.filter((p) => p.length > 2 && p !== "yes" && p !== "y")
      );
    }
  }
  const shuffled = [...questions].sort(() => Math.random() - 0.5);
  return {
    suggestions: shuffled.slice(0, Math.min(limit, questions.length)),
    formFlow: false,
  };
}
