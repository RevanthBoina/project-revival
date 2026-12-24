// Pure helpers shared by the Kaggle adapter and its routes: no network, no secrets, easy to test.
import type { z } from "zod/v4";

import type { KaggleJobStatus } from "@/lib/api-schemas/kaggle";

export type KaggleStatus = z.output<typeof KaggleJobStatus>;

const STATUS_NAMES: Record<string, KaggleStatus> = {
  queued: "queued",
  pending: "queued",
  running: "running",
  executing: "running",
  complete: "complete",
  completed: "complete",
  error: "error",
  failed: "error",
  cancelrequested: "cancelRequested",
  cancelacknowledged: "cancelAcknowledged",
  cancelled: "cancelAcknowledged",
  canceled: "cancelAcknowledged",
  newscript: "newScript",
};

/**
 * Kaggle answers with the enum name (`CANCEL_REQUESTED`), an older build sends `cancelRequested`, and a
 * prototype may add a state we have never seen. Anything unrecognised is `unknown`, which the app polls.
 */
export function normalizeStatus(raw: unknown): KaggleStatus {
  if (typeof raw !== "string") return "unknown";
  const key = raw.toLowerCase().replace(/[^a-z]/g, "");
  return STATUS_NAMES[key] ?? "unknown";
}

/** A run that is still moving and worth polling. `newScript` is a saved version that never ran. */
export function isActiveStatus(status: KaggleStatus): boolean {
  return status === "queued" || status === "running" || status === "cancelRequested";
}

export function isFinishedStatus(status: KaggleStatus): boolean {
  return status === "complete" || status === "error" || status === "cancelAcknowledged";
}

export interface NotebookRefParts {
  owner: string;
  slug: string;
  ref: string;
}

/** `Owner/Notebook-Slug` is case-insensitive on Kaggle; the canonical form is lowercase. */
export function parseNotebookRef(value: string): NotebookRefParts | null {
  const match = /^([A-Za-z0-9][A-Za-z0-9._-]{0,59})\/([A-Za-z0-9][A-Za-z0-9._-]{0,59})$/.exec(
    value.trim(),
  );
  if (!match) return null;
  const owner = (match[1] ?? "").toLowerCase();
  const slug = (match[2] ?? "").toLowerCase();
  return { owner, slug, ref: `${owner}/${slug}` };
}

/** Kaggle only lets an account drive notebooks it owns, so a job is owned by the credential that made it. */
export function isOwnedBy(owner: string, username: string): boolean {
  return owner.toLowerCase() === username.trim().toLowerCase();
}

export function versionLabelOf(versionNumber: number): string {
  return `v${Math.max(1, Math.trunc(versionNumber))}`;
}

export function versionNumberFromLabel(label: string): number | null {
  const match = /^v([1-9][0-9]{0,6})$/.exec(label);
  return match ? Number(match[1]) : null;
}

/** Stable id for a run: the notebook plus the version it submitted, so a poll can never land on a newer run. */
export function jobIdFor(notebookRef: string, versionLabel: string): string {
  return `${notebookRef}#${versionLabel}`;
}

export function notebookUrlFor(notebookRef: string): string {
  const parts = parseNotebookRef(notebookRef);
  return parts
    ? `https://www.kaggle.com/code/${parts.owner}/${parts.slug}`
    : "https://www.kaggle.com/code";
}

/** Kaggle reports a failed run in `failureMessage`; older responses nest it in `error`. */
export function failureMessageOf(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  return trimmed.length > 2000 ? `${trimmed.slice(0, 1997)}…` : trimmed;
}

/** Keeps the last `limit` characters of a log, so a long run cannot bloat a response or the device store. */
export function tailOf(text: string, limit: number): { text: string; truncated: boolean } {
  if (text.length <= limit) return { text, truncated: false };
  return { text: text.slice(text.length - limit), truncated: true };
}

/**
 * A Kaggle error body is `{ code, message }`; a proxy hiccup is HTML or nothing. Only the first is a real
 * answer from the API, and telling them apart lets the adapter fall back to the documented REST path.
 */
export function isKaggleErrorEnvelope(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  const record = value as { code?: unknown; message?: unknown };
  return typeof record.code === "number" && typeof record.message === "string";
}

/** One line of Kaggle's error text, with any echoed secret removed before it can reach a log or the app. */
export function errorDetail(value: unknown, secret?: string): string | null {
  let detail: string | null = null;
  if (isKaggleErrorEnvelope(value)) detail = (value as { message: string }).message;
  else if (
    value &&
    typeof value === "object" &&
    typeof (value as { error?: unknown }).error === "string"
  )
    detail = (value as { error: string }).error;
  if (!detail) return null;
  const cleaned = (secret ? detail.split(secret).join("[redacted]") : detail)
    .replace(/\s+/g, " ")
    .trim();
  return cleaned ? cleaned.slice(0, 300) : null;
}
