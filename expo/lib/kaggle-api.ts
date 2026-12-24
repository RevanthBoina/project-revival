import {
  ApiError,
  cancelKaggleJob,
  connectKaggleAccount,
  disconnectKaggleAccount,
  getKaggleJobLogs,
  getKaggleJobOutputs,
  getKaggleJobStatus,
  submitKaggleJob,
} from "./api.gen";
import type { KaggleCredential } from "./kaggle-credential";
import type { KaggleJobStatus, KaggleOutputFile } from "./kaggle";

const KNOWN_STATUSES: readonly string[] = [
  "queued",
  "running",
  "complete",
  "error",
  "cancelRequested",
  "cancelAcknowledged",
  "newScript",
  "unknown",
];

/** The message the app shows for anything that came back wrong from the backend or Kaggle. */
export function describeKaggleFailure(error: unknown): string {
  if (error instanceof ApiError) {
    const body = error.body;
    if (
      body &&
      typeof body === "object" &&
      typeof (body as { error?: unknown }).error === "string"
    ) {
      const message = (body as { error: string }).error.trim();
      if (message) return message;
    }
    if (error.status === 401) return "Sign in to EmptyFace to use Kaggle compute.";
    if (error.status === 403) return "This account may not use that notebook.";
    if (error.status === 404) return "Kaggle no longer has that notebook or run.";
    if (error.status === 429) return "Too many Kaggle requests. Wait a minute, then try again.";
    if (error.status === 503)
      return "The server could not reach Kaggle. Check the connection and try again.";
    if (error.status >= 500) return "EmptyFace could not finish that Kaggle request. Try again.";
    return "Kaggle did not accept that request. Check the details and try again.";
  }
  if (error instanceof Error) {
    if (error.name === "BackendUnavailableError") return error.message;
    if (error.name === "UpdateRequiredError") return error.message;
    if (/network|fetch/i.test(error.message)) {
      return "Could not reach the EmptyFace server. Check the connection and try again.";
    }
  }
  return "Something went wrong talking to Kaggle. Try again.";
}

function statusOf(value: string): KaggleJobStatus {
  return KNOWN_STATUSES.includes(value) ? (value as KaggleJobStatus) : "unknown";
}

export interface ConnectedAccount {
  username: string;
  hasNotebooks: boolean;
}

/** Validates the pasted key with Kaggle and reports the account it opens. */
export async function connectKaggle(credential: KaggleCredential): Promise<ConnectedAccount> {
  const answer = await connectKaggleAccount({
    credential: { username: credential.username.trim(), key: credential.key.trim() },
  });
  return { username: answer.username, hasNotebooks: answer.hasNotebooks };
}

/** Clears the backend's short-lived copies; the key itself is deleted from the device by the caller. */
export async function disconnectKaggle(): Promise<void> {
  await disconnectKaggleAccount();
}

export interface SubmittedRun {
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
  duplicate: boolean;
}

export async function submitKaggleRun(
  credential: KaggleCredential,
  run: {
    notebookRef: string;
    title: string;
    code: string;
    language: "python" | "r";
    kernelType: "script" | "notebook";
    accelerator: "cpu" | "gpu" | "tpu";
    internet: boolean;
    sessionTimeoutSeconds: number;
    datasetSources: string[];
  },
  idempotencyKey: string,
): Promise<SubmittedRun> {
  const answer = await submitKaggleJob({
    credential: { username: credential.username.trim(), key: credential.key.trim() },
    idempotencyKey,
    run,
  });
  return {
    ...answer.job,
    status: statusOf(answer.job.status),
    duplicate: answer.duplicate,
  };
}

export interface StatusReport {
  status: KaggleJobStatus;
  failureMessage: string | null;
  sessionId: number | null;
  checkedAt: number;
}

export async function fetchKaggleStatus(
  credential: KaggleCredential,
  job: { notebookRef: string; versionLabel: string },
): Promise<StatusReport> {
  const answer = await getKaggleJobStatus({
    credential,
    notebookRef: job.notebookRef,
    versionLabel: job.versionLabel,
  });
  return {
    status: statusOf(answer.status),
    failureMessage: answer.failureMessage,
    sessionId: answer.sessionId,
    checkedAt: answer.checkedAt,
  };
}

/** Longest log the device keeps in its own store; a longer one is trimmed to its newest part. */
const MAX_STORED_LOG = 20_000;

export async function fetchKaggleLogs(
  credential: KaggleCredential,
  job: { notebookRef: string; versionLabel: string },
): Promise<{ log: string; truncated: boolean; fetchedAt: number }> {
  const answer = await getKaggleJobLogs({
    credential,
    notebookRef: job.notebookRef,
    versionLabel: job.versionLabel,
  });
  const trimmed =
    answer.log.length > MAX_STORED_LOG ? answer.log.slice(-MAX_STORED_LOG) : answer.log;
  return {
    log: trimmed,
    truncated: answer.truncated || trimmed.length < answer.log.length,
    fetchedAt: answer.fetchedAt,
  };
}

export async function fetchKaggleOutputs(
  credential: KaggleCredential,
  job: { notebookRef: string; versionLabel: string },
): Promise<{ files: KaggleOutputFile[]; log: string | null; fetchedAt: number }> {
  const answer = await getKaggleJobOutputs({
    credential,
    notebookRef: job.notebookRef,
    versionLabel: job.versionLabel,
  });
  return {
    files: answer.files.map((file) => ({ name: file.name, url: file.url })),
    log: answer.log,
    fetchedAt: answer.fetchedAt,
  };
}

export async function stopKaggleRun(
  credential: KaggleCredential,
  job: { notebookRef: string; versionLabel: string; sessionId: number | null },
): Promise<{ cancelled: boolean; status: KaggleJobStatus; message: string }> {
  const answer = await cancelKaggleJob({
    credential,
    notebookRef: job.notebookRef,
    versionLabel: job.versionLabel,
    sessionId: job.sessionId,
  });
  return { cancelled: answer.cancelled, status: statusOf(answer.status), message: answer.message };
}
