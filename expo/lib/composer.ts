// The composer's choices, kept apart from React so they can be tested and read by the agent prompt.
// Only what this build can actually act on is modelled: Chat mode (Image and Video arrive with their presets),
// and Auto or the provider's own model. A reasoning-effort control is absent because the provider call in
// `chat-api.ts` sends no such parameter, and a control that changes nothing is worse than no control.

export type ComposerMode = "chat" | "image" | "video";

export interface ComposerSettings {
  mode: ComposerMode;
  /** The chat model for Chat mode; null means Auto, the provider's own model. */
  modelId: string | null;
  /** The preset an Image or Video message runs; null means the first preset for that task. */
  presetId: string | null;
}

export const DEFAULT_COMPOSER: ComposerSettings = {
  mode: "chat",
  modelId: null,
  presetId: null,
};

const MODES: readonly ComposerMode[] = ["chat", "image", "video"];

export function isComposerMode(value: unknown): value is ComposerMode {
  return typeof value === "string" && (MODES as readonly string[]).includes(value);
}

/** Saved settings may come from a newer build or a broken write; anything unreadable falls back to Auto. */
export function sanitizeComposerSettings(value: unknown): ComposerSettings {
  if (!value || typeof value !== "object") return DEFAULT_COMPOSER;
  const saved = value as Partial<ComposerSettings>;
  return {
    mode: isComposerMode(saved.mode) ? saved.mode : DEFAULT_COMPOSER.mode,
    modelId:
      typeof saved.modelId === "string" && saved.modelId.trim().length > 0
        ? saved.modelId.trim()
        : null,
    presetId:
      typeof saved.presetId === "string" && saved.presetId.trim().length > 0
        ? saved.presetId.trim()
        : null,
  };
}

export function modeLabel(mode: ComposerMode): string {
  if (mode === "image") return "Image";
  if (mode === "video") return "Video";
  return "Chat";
}

/** The model chip's text: `Auto` until the person picks one. */
export function modelLabel(settings: ComposerSettings, providerModelId: string | null): string {
  if (settings.modelId) return settings.modelId;
  if (providerModelId) return "Auto";
  return "No model";
}

/** What the composer adds to the system prompt for the next turn; empty when nothing was chosen. */
export function describeForAgent(
  settings: ComposerSettings,
  providerModelId: string | null,
): string {
  const lines: string[] = [];
  if (settings.mode !== "chat") {
    lines.push(
      settings.presetId
        ? `The person chose ${modeLabel(settings.mode)} mode with the "${settings.presetId}" preset; start it with kaggle_run_preset.`
        : `The person chose ${modeLabel(settings.mode)} mode; start it with kaggle_run_preset.`,
    );
  }
  if (settings.mode === "chat" && settings.modelId && settings.modelId !== providerModelId) {
    lines.push(
      `They asked for the model "${settings.modelId}" rather than the configured default (${providerModelId ?? "none"}).`,
    );
  }
  return lines.join("\n");
}

/** Drafts by conversation id, with `new` standing for a chat that does not exist yet. */
export type ComposerDrafts = Record<string, string>;

export const NEW_CHAT_DRAFT_KEY = "new";
const MAX_DRAFT_LENGTH = 20_000;
const MAX_DRAFTS = 200;

export function sanitizeDrafts(value: unknown): ComposerDrafts {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const drafts: ComposerDrafts = {};
  for (const [key, text] of Object.entries(value as Record<string, unknown>)) {
    if (typeof text !== "string" || text.length === 0) continue;
    drafts[key] = text.slice(0, MAX_DRAFT_LENGTH);
    if (Object.keys(drafts).length >= MAX_DRAFTS) break;
  }
  return drafts;
}

/** Storing a draft: an empty one removes the key, so abandoned chats leave nothing behind. */
export function withDraft(drafts: ComposerDrafts, key: string, text: string): ComposerDrafts {
  const trimmed = text.slice(0, MAX_DRAFT_LENGTH);
  if (trimmed.length === 0) {
    if (!(key in drafts)) return drafts;
    const { [key]: _dropped, ...rest } = drafts;
    return rest;
  }
  return { ...drafts, [key]: trimmed };
}

export function draftFor(drafts: ComposerDrafts, key: string): string {
  return drafts[key] ?? "";
}
