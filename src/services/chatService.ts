import { ChatOllama } from "@langchain/ollama";
import { HumanMessage, SystemMessage, AIMessage } from "@langchain/core/messages";
import { getFaqContextText, getAllFaqEntries } from "./faqService";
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
  content: string
): void {
  const session = sessions.get(sessionId);
  if (!session) return;
  const msg: ChatMessage = {
    role,
    content,
    timestamp: new Date().toISOString(),
  };
  session.messages.push(msg);
  session.updatedAt = new Date().toISOString();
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

/** Send user message, get assistant reply, persist both. Returns assistant reply text. Restricts answers to FAQ only; out-of-FAQ questions get a fixed refusal. */
export async function sendMessage(
  sessionId: string,
  userContent: string
): Promise<string> {
  const session = sessions.get(sessionId);
  if (!session) throw new Error("Session not found");

  appendMessage(sessionId, "user", userContent);

  const faqContext = getFaqContextText();
  const faqText = faqContext && !faqContext.includes("(FAQ is empty.)") ? faqContext : "";

  // Restrict bot to FAQ only: if question is not answerable from FAQ, return fixed refusal (no LLM answer).
  const answerable = await isQuestionAnswerableFromFaq(userContent, faqText || "(FAQ is empty.)");
  if (!answerable) {
    appendMessage(sessionId, "assistant", OUT_OF_FAQ_REPLY);
    return formatReplyToHtml(OUT_OF_FAQ_REPLY);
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
  return formatReplyToHtml(reply);
}

/** Suggest a few questions from the FAQ for the user (e.g. for "suggest questions" API). */
export function suggestQuestions(_sessionId: string, limit: number = 5): string[] {
  const entries = getAllFaqEntries();
  const questions = entries.map((e) => e.question);
  // Shuffle lightly and take up to `limit`
  const shuffled = [...questions].sort(() => Math.random() - 0.5);
  return shuffled.slice(0, Math.min(limit, questions.length));
}
