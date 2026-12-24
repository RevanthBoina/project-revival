import { z } from "zod/v4";

// Shapes the phone exchanges for Kaggle compute. The credential travels in a POST body, never in a URL,
// so it cannot land in access logs or proxy caches; no operation echoes it back.

/** Kaggle's kernel worker states, flattened to the names the app shows. */
export const KAGGLE_JOB_STATUSES = [
  "queued",
  "running",
  "complete",
  "error",
  "cancelRequested",
  "cancelAcknowledged",
  "newScript",
  "unknown",
] as const;

export const KaggleJobStatus = z.enum(KAGGLE_JOB_STATUSES);

/** A Kaggle username and the API key from that account's kaggle.json, or a `KGAT_` access token. */
export const KaggleCredential = z.object({
  username: z
    .string()
    .min(1)
    .max(64)
    .regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/, "Use the Kaggle username from kaggle.json"),
  key: z.string().min(8).max(512),
});

/** `owner/notebook-slug`, the reference Kaggle's kernel API uses. */
export const KaggleNotebookRef = z
  .string()
  .min(3)
  .max(120)
  .regex(
    /^[A-Za-z0-9][A-Za-z0-9._-]{0,59}\/[A-Za-z0-9][A-Za-z0-9._-]{0,59}$/,
    "Use owner/notebook-slug",
  );

/** Kaggle labels a kernel version `v<N>`; the bare number is rejected by the API. */
export const KaggleVersionLabel = z
  .string()
  .regex(/^v[1-9][0-9]{0,6}$/, "Use a version label such as v3");

export const KAGGLE_ACCELERATORS = ["cpu", "gpu", "tpu"] as const;
export const KAGGLE_LANGUAGES = ["python", "r"] as const;
export const KAGGLE_KERNEL_TYPES = ["script", "notebook"] as const;

export const KaggleRunSpec = z.object({
  notebookRef: KaggleNotebookRef,
  title: z.string().min(5).max(120),
  code: z.string().min(1).max(200_000),
  language: z.enum(KAGGLE_LANGUAGES),
  kernelType: z.enum(KAGGLE_KERNEL_TYPES),
  accelerator: z.enum(KAGGLE_ACCELERATORS),
  internet: z.boolean(),
  sessionTimeoutSeconds: z.number().int().min(60).max(32_400),
  datasetSources: z.array(KaggleNotebookRef).max(10),
});

/** What the app keeps for one submitted run. */
export const KaggleJob = z.object({
  jobId: z.string().min(3).max(200),
  username: z.string().min(1).max(64),
  notebookRef: KaggleNotebookRef,
  notebookUrl: z.string().max(400),
  title: z.string().max(120),
  versionLabel: KaggleVersionLabel,
  versionNumber: z.number().int().nonnegative(),
  status: KaggleJobStatus,
  failureMessage: z.string().max(2000).nullable(),
  submittedAt: z.number().int().nonnegative(),
  completedAt: z.number().int().nonnegative().nullable(),
  /** Kaggle's session id, when a response exposes it; cancellation needs it. */
  sessionId: z.number().int().nonnegative().nullable(),
});

export const KaggleStatusReport = z.object({
  jobId: z.string().min(3).max(200),
  versionLabel: KaggleVersionLabel,
  status: KaggleJobStatus,
  failureMessage: z.string().max(2000).nullable(),
  sessionId: z.number().int().nonnegative().nullable(),
  checkedAt: z.number().int().nonnegative(),
});

export const KaggleOutputFile = z.object({
  name: z.string().min(1).max(300),
  /** Short-lived signed download URL Kaggle issues for this file. */
  url: z.string().min(1).max(4000),
});

export const KaggleOutputs = z.object({
  jobId: z.string().min(3).max(200),
  versionLabel: KaggleVersionLabel,
  files: z.array(KaggleOutputFile).max(200),
  log: z.string().max(20_000).nullable(),
  fetchedAt: z.number().int().nonnegative(),
});

export const KaggleLogs = z.object({
  jobId: z.string().min(3).max(200),
  versionLabel: KaggleVersionLabel,
  log: z.string().max(200_000),
  truncated: z.boolean(),
  fetchedAt: z.number().int().nonnegative(),
});

/** The credential plus the exact run a read operation is about. */
export const KaggleJobTarget = z.object({
  credential: KaggleCredential,
  notebookRef: KaggleNotebookRef,
  versionLabel: KaggleVersionLabel,
});

export const KaggleCancelRequest = KaggleJobTarget.extend({
  /** The session id a previous response exposed, when there was one. */
  sessionId: z.number().int().min(1).max(2_000_000_000).nullable(),
});
