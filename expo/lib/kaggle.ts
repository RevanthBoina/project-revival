// Kaggle compute as the app thinks about it: notebooks, runs, files. Protocol details live on the backend
// adapter; nothing here knows Kaggle's endpoints.

import type { TaskRef } from "./tasks/contract";

export const KAGGLE_SETTINGS_URL = "https://www.kaggle.com/settings/api";

export type KaggleJobStatus =
  | "queued"
  | "running"
  | "complete"
  | "error"
  | "cancelRequested"
  | "cancelAcknowledged"
  | "newScript"
  | "unknown"
  | "__unknown__";

export type KaggleAccelerator = "cpu" | "gpu" | "tpu";

export interface KaggleAccount {
  username: string;
  connectedAt: number;
}

export interface KaggleRunConfig {
  notebookRef: string;
  title: string;
  code: string;
  language: "python" | "r";
  kernelType: "script" | "notebook";
  accelerator: KaggleAccelerator;
  internet: boolean;
  sessionTimeoutSeconds: number;
  datasetSources: string[];
}

export interface KaggleOutputFile {
  name: string;
  /** Kaggle signs this link for a short while; it is only good right after it is issued. */
  url: string;
}

export interface KaggleJob {
  jobId: string;
  username: string;
  notebookRef: string;
  notebookUrl: string;
  title: string;
  versionLabel: string;
  versionNumber: number;
  status: KaggleJobStatus;
  failureMessage: string | null;
  submittedAt: number;
  completedAt: number | null;
  sessionId: number | null;
  /** When the app last heard from Kaggle about this run. */
  lastCheckedAt: number;
  /** Tail of the execution log, kept so a restart still shows the run. */
  log?: string | undefined;
  logFetchedAt?: number | undefined;
  outputs?: KaggleOutputFile[] | undefined;
  /** Set when the run was started from a preset, so every screen can label it without asking Kaggle. */
  task?: TaskRef | undefined;
  outputsFetchedAt?: number | undefined;
  cancelMessage?: string | undefined;
}

export interface SavedArtifact {
  id: string;
  jobId: string;
  notebookRef: string;
  versionLabel: string;
  name: string;
  /** Where the bytes live on this device; absent only while a save is still running. */
  uri: string;
  bytes: number;
  savedAt: number;
}

const ALL_STATUSES: readonly string[] = [
  "queued",
  "running",
  "complete",
  "error",
  "cancelRequested",
  "cancelAcknowledged",
  "newScript",
  "unknown",
  "__unknown__",
];

export function isKaggleJobStatus(value: unknown): value is KaggleJobStatus {
  return typeof value === "string" && ALL_STATUSES.includes(value);
}

export function isActiveStatus(status: KaggleJobStatus): boolean {
  return status === "queued" || status === "running" || status === "cancelRequested";
}

export function isFinishedStatus(status: KaggleJobStatus): boolean {
  return (
    status === "complete" ||
    status === "error" ||
    status === "cancelAcknowledged" ||
    status === "newScript"
  );
}

export type StatusTone = "pending" | "active" | "done" | "error" | "muted";

export function statusLabel(status: KaggleJobStatus): { label: string; tone: StatusTone } {
  switch (status) {
    case "queued":
      return { label: "Queued", tone: "pending" };
    case "running":
      return { label: "Running", tone: "active" };
    case "complete":
      return { label: "Finished", tone: "done" };
    case "error":
      return { label: "Failed", tone: "error" };
    case "cancelRequested":
      return { label: "Stopping", tone: "pending" };
    case "cancelAcknowledged":
      return { label: "Stopped", tone: "muted" };
    case "newScript":
      return { label: "Saved, not run", tone: "muted" };
    default:
      return { label: "Waiting for Kaggle", tone: "pending" };
  }
}

/** `owner/notebook-slug`, lowercased, or null when the text is not a notebook reference. */
export function normalizeNotebookRef(value: string): string | null {
  const match = /^([A-Za-z0-9][A-Za-z0-9._-]{0,59})\/([A-Za-z0-9][A-Za-z0-9._-]{0,59})$/.exec(
    value.trim(),
  );
  if (!match) return null;
  return `${(match[1] ?? "").toLowerCase()}/${(match[2] ?? "").toLowerCase()}`;
}

/** Kaggle derives the notebook's URL from its title, so the title has to survive the round trip. */
export function slugForTitle(title: string): string {
  return (
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 50) || "emptyface-run"
  );
}

/** A script that leaves two real files behind, so the Library has something to keep after the first run. */
export function notebookTemplate(notebookRef: string, language: "python" | "r"): string {
  if (language === "r") {
    return `info <- c(
  "EmptyFace run from Kaggle compute",
  paste("notebook:", "${notebookRef}"),
  paste("ran_at:", format(Sys.time(), tz = "UTC")),
  R.version.string
)

report <- c(
  "{",
  paste0('  "notebook": "', "${notebookRef}", '",'),
  paste0('  "ran_at": "', format(Sys.time(), tz = "UTC"), '"'),
  "}"
)

writeLines(report, "emptyface-report.json")
writeLines(info, "emptyface-log.txt")
cat(paste(info, collapse = "\\n"), "\\n")
`;
  }
  return `import json
import platform
import sys
from datetime import datetime, timezone

run = {
    "notebook": "${notebookRef}",
    "ran_at": datetime.now(timezone.utc).isoformat(),
    "python": sys.version.split()[0],
    "machine": platform.platform(),
}

with open("emptyface-report.json", "w", encoding="utf-8") as handle:
    json.dump(run, handle, indent=2)

with open("emptyface-log.txt", "w", encoding="utf-8") as handle:
    handle.write("EmptyFace run from Kaggle compute\\n")
    for key, value in run.items():
        handle.write(f"{key}: {value}\\n")

print("EmptyFace run finished")
print(json.dumps(run, indent=2))
`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 KB";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Short relative time for a run or a saved file. */
export function relativeTime(timestamp: number, now = Date.now()): string {
  const seconds = Math.max(0, Math.round((now - timestamp) / 1000));
  if (seconds < 45) return "just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days} d ago`;
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(
    new Date(timestamp),
  );
}

/** A key the backend can recognise, so a retried submission never queues a second run. */
export function makeIdempotencyKey(): string {
  const random = Math.random().toString(36).slice(2, 12);
  return `${Date.now().toString(36)}-${random}`;
}

export function makeArtifactId(jobId: string, name: string): string {
  return `${jobId}::${name}`;
}

export interface StatusReport {
  status: KaggleJobStatus;
  failureMessage: string | null;
  sessionId: number | null;
  checkedAt: number;
}

/** Folds one status answer into a stored run, closing it once Kaggle has finished with it. */
export function withStatus(job: KaggleJob, report: StatusReport): KaggleJob {
  return {
    ...job,
    status: report.status,
    failureMessage: report.failureMessage,
    sessionId: report.sessionId ?? job.sessionId,
    lastCheckedAt: report.checkedAt,
    completedAt: isFinishedStatus(report.status) ? (job.completedAt ?? report.checkedAt) : null,
  };
}

/** True when two stored versions of a run differ in anything the poll shows. */
export function statusChanged(before: KaggleJob, after: KaggleJob): boolean {
  return (
    before.status !== after.status ||
    before.failureMessage !== after.failureMessage ||
    before.sessionId !== after.sessionId ||
    before.completedAt !== after.completedAt
  );
}

/** A dataset to attach, as `owner/dataset-slug`; accepts a pasted kaggle.com/datasets link too. */
export function normalizeDatasetRef(value: string): string | null {
  const text = value
    .trim()
    .replace(/^https?:\/\/(www\.)?kaggle\.com\/datasets\//i, "")
    .replace(/[?#].*$/, "")
    .replace(/\/+$/, "");
  return normalizeNotebookRef(text);
}

/** Kaggle attaches at most this many datasets to one run. */
export const MAX_DATASET_SOURCES = 10;

/** The last run the person submitted, kept so the next one starts from it instead of a blank form. */
export function isKaggleRunConfig(value: unknown): value is KaggleRunConfig {
  if (!value || typeof value !== "object") return false;
  const run = value as Partial<KaggleRunConfig>;
  return (
    typeof run.notebookRef === "string" &&
    typeof run.title === "string" &&
    typeof run.code === "string" &&
    (run.language === "python" || run.language === "r") &&
    (run.kernelType === "script" || run.kernelType === "notebook") &&
    (run.accelerator === "cpu" || run.accelerator === "gpu" || run.accelerator === "tpu") &&
    typeof run.internet === "boolean" &&
    typeof run.sessionTimeoutSeconds === "number" &&
    Array.isArray(run.datasetSources) &&
    run.datasetSources.every((item) => typeof item === "string")
  );
}
