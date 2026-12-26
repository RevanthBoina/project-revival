// One search box over what this device actually holds: chats, Kaggle runs, saved files and the model presets.
// Pure and device-local; nothing is queried remotely.
import type { Conversation } from "./conversation";
import type { KaggleJob, SavedArtifact } from "./kaggle";
import { MODEL_PRESETS, type ModelPreset } from "./models/registry";

export type SearchCategory = "chats" | "tasks" | "files" | "models";

export interface SearchTarget {
  type: SearchCategory;
  id: string;
}

export interface SearchHit {
  id: string;
  category: SearchCategory;
  title: string;
  /** The line under the title: where the match was found, or what the row is. */
  snippet: string | null;
  target: SearchTarget;
  /** Newest first inside a category. */
  at: number;
}

export interface SearchInput {
  conversations: Conversation[];
  jobs: KaggleJob[];
  artifacts: SavedArtifact[];
  models?: readonly ModelPreset[];
}

const CATEGORY_LIMITS: Record<SearchCategory, number> = {
  chats: 12,
  tasks: 8,
  files: 8,
  models: 4,
};

const SNIPPET_LENGTH = 90;

function normalize(value: string): string {
  return value.toLowerCase();
}

/** The text around the first match, on one line, with ellipses where it was cut. */
export function snippetAround(text: string, query: string): string | null {
  const flat = text.replace(/\s+/g, " ").trim();
  if (!flat) return null;
  const at = normalize(flat).indexOf(normalize(query));
  if (at < 0) return null;
  const start = Math.max(0, at - 30);
  const slice = flat.slice(start, start + SNIPPET_LENGTH).trim();
  return `${start > 0 ? "…" : ""}${slice}${start + SNIPPET_LENGTH < flat.length ? "…" : ""}`;
}

/** Where a chat mentions the query, skipping the title that is already on the row. */
function chatSnippet(conversation: Conversation, query: string): string | null {
  const needle = normalize(query);
  for (const message of conversation.messages) {
    if (!normalize(message.content).includes(needle)) continue;
    return snippetAround(message.content, query);
  }
  return null;
}

export function searchAll(input: SearchInput, query: string): SearchHit[] {
  const needle = normalize(query).trim();
  if (needle.length === 0) return [];

  const chats: SearchHit[] = [];
  for (const conversation of input.conversations) {
    const inTitle = normalize(conversation.title).includes(needle);
    const snippet = chatSnippet(conversation, needle);
    if (!inTitle && !snippet) continue;
    chats.push({
      id: `chat-${conversation.id}`,
      category: "chats",
      title: conversation.title,
      snippet,
      target: { type: "chats", id: conversation.id },
      at: conversation.updatedAt,
    });
    if (chats.length >= CATEGORY_LIMITS.chats) break;
  }

  const tasks: SearchHit[] = [];
  for (const job of [...input.jobs].sort((a, b) => b.submittedAt - a.submittedAt)) {
    const haystack = normalize(`${job.title} ${job.notebookRef}`);
    if (!haystack.includes(needle)) continue;
    tasks.push({
      id: `task-${job.jobId}`,
      category: "tasks",
      title: job.title || job.notebookRef,
      snippet: `${job.status} · ${job.notebookRef} ${job.versionLabel}`,
      target: { type: "tasks", id: job.jobId },
      at: job.submittedAt,
    });
    if (tasks.length >= CATEGORY_LIMITS.tasks) break;
  }

  const files: SearchHit[] = [];
  for (const artifact of [...input.artifacts].sort((a, b) => b.savedAt - a.savedAt)) {
    if (!normalize(artifact.name).includes(needle)) continue;
    files.push({
      id: `file-${artifact.id}`,
      category: "files",
      title: artifact.name,
      snippet: `${artifact.notebookRef} ${artifact.versionLabel}`,
      target: { type: "files", id: artifact.id },
      at: artifact.savedAt,
    });
    if (files.length >= CATEGORY_LIMITS.files) break;
  }

  const models: SearchHit[] = [];
  for (const preset of input.models ?? MODEL_PRESETS) {
    if (!normalize(`${preset.label} ${preset.id} ${preset.taskType}`).includes(needle)) continue;
    models.push({
      id: `model-${preset.id}`,
      category: "models",
      title: preset.label,
      snippet: `${preset.taskType} · ${preset.accelerator.toUpperCase()} · ${preset.status}`,
      target: { type: "models", id: preset.id },
      // A preset is not an event: it sorts after everything dated, in catalogue order.
      at: 0,
    });
    if (models.length >= CATEGORY_LIMITS.models) break;
  }

  return [...chats, ...tasks, ...files, ...models];
}

export function hitsIn(hits: SearchHit[], category: SearchCategory | "all"): SearchHit[] {
  return category === "all" ? hits : hits.filter((hit) => hit.category === category);
}

export function countFor(hits: SearchHit[], category: SearchCategory): number {
  return hits.filter((hit) => hit.category === category).length;
}
