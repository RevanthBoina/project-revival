import type { AgentEvent } from "./agent/tools";

export type MessageRole = "user" | "assistant";
export type MessageStatus = "complete" | "streaming" | "failed";

/** One command the assistant ran while answering, with the card the chat shows for it. */
export interface ChatEvent extends AgentEvent {
  id: string;
  at: number;
}

export interface ChatMessage {
  id: string;
  role: MessageRole;
  content: string;
  status: MessageStatus;
  createdAt: number;
  /** Present on replies that ran Kaggle commands; oldest first. */
  events?: ChatEvent[] | undefined;
}

const TONES: readonly string[] = ["info", "success", "warning", "error"];

export function makeChatEvent(event: AgentEvent): ChatEvent {
  return { ...event, id: makeLocalId(), at: Date.now() };
}

/** Saved conversations may hold anything; a card is kept only when every field reads back as itself. */
export function isChatEvent(value: unknown): value is ChatEvent {
  if (!value || typeof value !== "object") return false;
  const event = value as Partial<ChatEvent>;
  return (
    typeof event.id === "string" &&
    typeof event.title === "string" &&
    typeof event.tone === "string" &&
    TONES.includes(event.tone) &&
    typeof event.at === "number" &&
    (event.detail === undefined || typeof event.detail === "string") &&
    (event.href === undefined || typeof event.href === "string")
  );
}

export interface Conversation {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  messages: ChatMessage[];
  /** The project this chat is filed under on this device; absent for chats in the plain history. */
  projectId?: string | undefined;
}

export function titleForPrompt(prompt: string): string {
  const normalized = prompt.replace(/\s+/g, " ").trim();
  return normalized.length <= 42 ? normalized : `${normalized.slice(0, 39)}…`;
}

export function makeLocalId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
