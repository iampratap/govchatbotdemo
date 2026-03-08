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
}

/** Chat session: id, messages, optional user identifier. */
export interface ChatSession {
  sessionId: string;
  userId?: string;
  ip?: string;
  messages: ChatMessage[];
  createdAt: string;
  updatedAt: string;
}
