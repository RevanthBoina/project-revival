// The sidebar's two lists: a pinned shortlist the person curates, and everything else in day buckets. Pure
// functions over the conversations the app already holds, so the sidebar, search and tests read one definition.
import type { Conversation } from "./conversation";

const DAY_MS = 86_400_000;

export interface HistorySection {
  key: "today" | "yesterday" | "week" | "older";
  label: string;
  items: Conversation[];
}

const SECTIONS: ReadonlyArray<Omit<HistorySection, "items">> = [
  { key: "today", label: "Today" },
  { key: "yesterday", label: "Yesterday" },
  { key: "week", label: "Previous 7 days" },
  { key: "older", label: "Older" },
];

function startOfDay(timestamp: number): number {
  const date = new Date(timestamp);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

/** Whole days between two moments, counted on the calendar rather than on 24-hour blocks. */
export function daysAgo(at: number, now: number): number {
  return Math.round((startOfDay(now) - startOfDay(at)) / DAY_MS);
}

function sectionKeyOf(at: number, now: number): HistorySection["key"] {
  const days = daysAgo(at, now);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 7) return "week";
  return "older";
}

/** Conversations newest first, under the section headings the sidebar shows. Empty sections are left out. */
export function historySections(
  conversations: readonly Conversation[],
  now = Date.now(),
): HistorySection[] {
  const buckets = new Map<HistorySection["key"], Conversation[]>();
  for (const conversation of [...conversations].sort((a, b) => b.updatedAt - a.updatedAt)) {
    const key = sectionKeyOf(conversation.updatedAt, now);
    const list = buckets.get(key);
    if (list) list.push(conversation);
    else buckets.set(key, [conversation]);
  }
  return SECTIONS.flatMap((section) => {
    const items = buckets.get(section.key);
    return items && items.length > 0 ? [{ ...section, items }] : [];
  });
}

/**
 * The pinned list in the order the person pinned things, skipping ids whose conversation is gone. Pins are a
 * shortlist of existing chats, never a second copy of them.
 */
export function pinnedConversations(
  conversations: readonly Conversation[],
  pinnedIds: readonly string[],
): Conversation[] {
  const byId = new Map(conversations.map((conversation) => [conversation.id, conversation]));
  return pinnedIds.flatMap((id) => {
    const found = byId.get(id);
    return found ? [found] : [];
  });
}

/** Pins read back from storage: strings only, no duplicates, and only chats this device still holds. */
export function sanitizePins(value: unknown, conversations: readonly Conversation[]): string[] {
  if (!Array.isArray(value)) return [];
  const known = new Set(conversations.map((conversation) => conversation.id));
  const seen = new Set<string>();
  const pins: string[] = [];
  for (const item of value) {
    if (typeof item !== "string" || !known.has(item) || seen.has(item)) continue;
    seen.add(item);
    pins.push(item);
  }
  return pins;
}

/** Adds or removes one pin without disturbing the others. */
export function togglePin(pinnedIds: readonly string[], id: string): string[] {
  return pinnedIds.includes(id) ? pinnedIds.filter((item) => item !== id) : [...pinnedIds, id];
}
