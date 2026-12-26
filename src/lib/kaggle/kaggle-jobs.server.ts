// Turns the Kaggle adapter into the operations the phone calls: ownership checks, one persistent job shape,
// and idempotent submission. No credential is stored here; every call carries the caller's own Kaggle key,
// which the adapter uses for that one request and drops.
import { apiError } from "@/lib/api-route";

import {
  cancelKernelSession,
  fetchKernelLog,
  getCurrentVersionNumber,
  findKernelSessionId,
  getKernelSessionStatus,
  KaggleFailure,
  listKernelSessionOutput,
  listNotebookRefs,
  submitKernelVersion,
  type KaggleCredentials,
  type KaggleSubmitResult,
  type KaggleStatusSnapshot,
  type KaggleSubmitSpec,
} from "./kaggle-client.server";
import {
  isActiveStatus,
  isOwnedBy,
  jobIdFor,
  notebookUrlFor,
  parseNotebookRef,
  tailOf,
  versionLabelOf,
  type KaggleStatus,
} from "./kaggle-contract";

export interface KaggleJobRecord {
  jobId: string;
  username: string;
  notebookRef: string;
  notebookUrl: string;
  title: string;
  versionLabel: string;
  versionNumber: number;
  status: KaggleStatus;
  failureMessage: string | null;
  submittedAt: number;
  completedAt: number | null;
  sessionId: number | null;
}

const MAX_LOG_CHARACTERS = 200_000;
const OUTPUT_LOG_CHARACTERS = 20_000;

function logTail(log: string): { log: string; truncated: boolean } {
  const tail = tailOf(log, MAX_LOG_CHARACTERS);
  return { log: tail.text, truncated: tail.truncated };
}

/**
 * Kaggle's own message already says what to do; a failure it never explained keeps its own error so the route
 * answers 500 and the server log holds the cause. Routes throw whatever this returns.
 */
export function kaggleApiError(error: unknown): Error {
  if (!(error instanceof KaggleFailure))
    return error instanceof Error ? error : new Error("Kaggle request failed.");
  switch (error.kind) {
    case "credentials":
      return apiError(422, error.message);
    case "forbidden":
    case "permission":
      return apiError(403, error.message);
    case "notFound":
      return apiError(404, error.message);
    case "rateLimited":
      return apiError(429, error.message);
    case "rejected":
      return apiError(422, error.message);
    case "network":
      return apiError(503, error.message);
    case "unavailable":
    case "missingEndpoint":
      return apiError(502, error.message);
  }
}

/** The notebook must be one this Kaggle account owns; Kaggle would refuse anything else anyway. */
function ownedNotebook(notebookRef: string, credential: KaggleCredentials) {
  const notebook = parseNotebookRef(notebookRef);
  if (!notebook) throw apiError(400, "Use a notebook reference in the form owner/notebook-slug.");
  if (!isOwnedBy(notebook.owner, credential.username)) {
    throw apiError(
      403,
      "That notebook belongs to another Kaggle account. Use a notebook your connected account owns.",
    );
  }
  return notebook;
}

async function listedRefs(credential: KaggleCredentials, user?: string): Promise<string[] | null> {
  try {
    return await listNotebookRefs(credential, user);
  } catch {
    return null;
  }
}

/** Kaggle's own wording without the sentence this server put around it. */
function kaggleWords(error: KaggleFailure): string {
  return error.message.replace(/^Kaggle (?:refused access|rejected) while [^:]+: /, "");
}

/**
 * Kaggle answers "Permission 'kernels.get' was denied" both when the key may not read run data and when the
 * notebook is not under the connected account. The notebook list is the one call such a key can always make, so
 * it settles which of the two this is. An empty or unreadable list settles nothing and keeps Kaggle's words,
 * because a wrong account name would otherwise be reported as a deleted notebook.
 */
async function explainRefusal(
  credential: KaggleCredentials,
  notebook: { ref: string; slug: string },
  error: unknown,
): Promise<unknown> {
  if (!(error instanceof KaggleFailure) || error.kind !== "permission") return error;
  const own = await listedRefs(credential, credential.username);
  const underThisName = own?.includes(notebook.ref.toLowerCase()) ?? false;
  if (underThisName) {
    return new KaggleFailure(
      "permission",
      403,
      `Kaggle let this key list your notebooks but not read ${notebook.ref} (${kaggleWords(error)}). Create a new API token from Kaggle settings (Create New Token) and connect it again.`,
    );
  }

  // A notebook with this slug listed under another name means the connected username is not the one the key
  // belongs to; that is worth saying exactly, because it is fixed by reconnecting once.
  const canonical = (await listedRefs(credential)) ?? [];
  const elsewhere = canonical.find(
    (ref) =>
      ref.endsWith(`/${notebook.slug.toLowerCase()}`) &&
      !ref.startsWith(`${credential.username.trim().toLowerCase()}/`),
  );
  if (elsewhere) {
    return new KaggleFailure(
      "notFound",
      404,
      `Kaggle lists this notebook as ${elsewhere}, but EmptyFace is connected as ${credential.username}. Reconnect with the Kaggle username ${elsewhere.split("/")[0]}, then start the run again.`,
    );
  }

  // A list that came back with nothing proves nothing: the name may simply be wrong.
  if (own && own.length > 0) {
    return new KaggleFailure(
      "notFound",
      404,
      `Kaggle does not list ${notebook.ref} under this account, so it may have been renamed, moved or deleted. Open it on kaggle.com, or start a new run.`,
    );
  }
  return error;
}

// ---------------------------------------------------------------------------------------------------------------
// Idempotent submission
//
// `push` creates a new version every time it is called, so a retried request must not reach Kaggle twice. Two
// guards, both keyed to the authenticated app user: this short-lived memo answers an exact retry with the job it
// already created, and the status check below refuses to queue a second run on a notebook that already has one
// queued or running. The memo survives only as long as the process; the status check holds across restarts.
// ---------------------------------------------------------------------------------------------------------------

interface MemoEntry {
  jobId: string;
  job: KaggleJobRecord;
  at: number;
}

const MEMO_TTL_MS = 30 * 60 * 1000;
const MEMO_LIMIT = 400;
const submissions = new Map<string, MemoEntry>();

function memoKey(userId: string, idempotencyKey: string): string {
  return `${userId}:${idempotencyKey}`;
}

function pruneSubmissions(now: number): void {
  for (const [key, entry] of submissions) {
    if (now - entry.at > MEMO_TTL_MS) submissions.delete(key);
  }
  while (submissions.size > MEMO_LIMIT) {
    const oldest = submissions.keys().next().value;
    if (oldest === undefined) break;
    submissions.delete(oldest);
  }
}

export function recallSubmission(userId: string, idempotencyKey: string): KaggleJobRecord | null {
  const entry = submissions.get(memoKey(userId, idempotencyKey));
  if (!entry) return null;
  if (Date.now() - entry.at > MEMO_TTL_MS) {
    submissions.delete(memoKey(userId, idempotencyKey));
    return null;
  }
  return entry.job;
}

export function forgetSubmissions(userId: string): void {
  for (const key of [...submissions.keys()]) {
    if (key.startsWith(`${userId}:`)) submissions.delete(key);
  }
}

export interface SubmitRunRequest {
  userId: string;
  credential: KaggleCredentials;
  idempotencyKey: string;
  spec: KaggleSubmitSpec;
}

/** Queues one notebook run and returns the job that tracks it. */
export async function submitRun(
  request: SubmitRunRequest,
): Promise<{ job: KaggleJobRecord; duplicate: boolean }> {
  const existing = recallSubmission(request.userId, request.idempotencyKey);
  if (existing) return { job: existing, duplicate: true };

  const notebook = ownedNotebook(
    `${request.spec.notebook.owner}/${request.spec.notebook.slug}`,
    request.credential,
  );

  // A retry whose answer was lost would otherwise queue a second version behind the first. Reading the current
  // state is a courtesy though, not a gate: a surface that refuses to answer must not stop a push Kaggle would
  // accept. Only a run that is definitely still in flight stops it, and a key Kaggle rejects still fails here.
  let latest: KaggleStatusSnapshot | null = null;
  try {
    latest = await getKernelSessionStatus(request.credential, notebook);
  } catch (error) {
    if (error instanceof KaggleFailure && error.kind === "credentials") throw kaggleApiError(error);
    latest = null;
  }
  if (latest && isActiveStatus(latest.status)) {
    throw apiError(
      409,
      `This notebook already has a ${latest.status === "queued" ? "queued" : "running"} run. Wait for it to finish, then submit again.`,
    );
  }

  let pushed: KaggleSubmitResult;
  try {
    pushed = await submitKernelVersion(request.credential, request.spec);
  } catch (error) {
    throw kaggleApiError(error);
  }

  // Kaggle answers a push with the ref it actually created. Using that ref, rather than the one that was asked
  // for, is what keeps the tracked run the same notebook every later call reads.
  const created = parseNotebookRef(pushed.ref);
  if (created && !isOwnedBy(created.owner, request.credential.username)) {
    throw apiError(
      409,
      `Kaggle created this run under the account ${created.owner}, but EmptyFace is connected as ${request.credential.username}. Reconnect with the Kaggle username ${created.owner}, then submit again.`,
    );
  }
  const target = created ?? notebook;

  let versionNumber = pushed.versionNumber;
  if (versionNumber <= 0) {
    try {
      versionNumber = (await getCurrentVersionNumber(request.credential, target)) ?? 0;
    } catch {
      versionNumber = 0;
    }
  }

  // Kaggle numbers versions from 1; an answer without one is tracked as v1 rather than losing the run.
  const versionLabel = versionLabelOf(versionNumber > 0 ? versionNumber : 1);
  const now = Date.now();
  const job: KaggleJobRecord = {
    jobId: jobIdFor(target.ref, versionLabel),
    username: request.credential.username,
    notebookRef: target.ref,
    notebookUrl: pushed.url || notebookUrlFor(target.ref),
    title: request.spec.title,
    versionLabel,
    versionNumber: versionNumber > 0 ? versionNumber : 1,
    status: "queued",
    failureMessage: null,
    submittedAt: now,
    completedAt: null,
    sessionId: null,
  };
  submissions.set(memoKey(request.userId, request.idempotencyKey), {
    jobId: job.jobId,
    job,
    at: now,
  });
  pruneSubmissions(now);
  return { job, duplicate: false };
}

export async function readRunStatus(
  credential: KaggleCredentials,
  notebookRef: string,
  versionLabel: string,
): Promise<{
  status: KaggleStatus;
  failureMessage: string | null;
  sessionId: number | null;
  checkedAt: number;
}> {
  const notebook = ownedNotebook(notebookRef, credential);
  try {
    const snapshot = await getKernelSessionStatus(credential, notebook, versionLabel);
    return { ...snapshot, checkedAt: Date.now() };
  } catch (error) {
    throw kaggleApiError(await explainRefusal(credential, notebook, error));
  }
}

/**
 * Live log first: the stream endpoint follows a session while it runs and replays the stored log after it ends.
 * If that is unavailable, the output listing carries the same log, so one of the two answers.
 */
export async function readRunLogs(
  credential: KaggleCredentials,
  notebookRef: string,
  versionLabel: string,
): Promise<{ log: string; truncated: boolean; fetchedAt: number }> {
  const notebook = ownedNotebook(notebookRef, credential);
  let live: unknown = null;
  try {
    const log = await fetchKernelLog(credential, notebook, versionLabel);
    if (log.trim()) return { ...logTail(log), fetchedAt: Date.now() };
  } catch (issue) {
    live = issue;
  }
  try {
    const listing = await listKernelSessionOutput(credential, notebook, versionLabel);
    if (listing.log) return { ...logTail(listing.log), fetchedAt: Date.now() };
    return { log: "", truncated: false, fetchedAt: Date.now() };
  } catch (issue) {
    // The output listing is the better witness: the live stream is the call Kaggle is likeliest to refuse.
    const cause = await explainRefusal(credential, notebook, issue ?? live);
    throw kaggleApiError(cause);
  }
}

export async function readRunOutputs(
  credential: KaggleCredentials,
  notebookRef: string,
  versionLabel: string,
): Promise<{ files: Array<{ name: string; url: string }>; log: string | null; fetchedAt: number }> {
  const notebook = ownedNotebook(notebookRef, credential);
  try {
    const listing = await listKernelSessionOutput(credential, notebook, versionLabel);
    const files = listing.files
      .filter((file) => file.name && file.url)
      .slice(0, 200)
      .map((file) => ({ name: file.name.slice(0, 300), url: file.url.slice(0, 4000) }));
    const log = listing.log ? tailOf(listing.log, OUTPUT_LOG_CHARACTERS).text : null;
    return { files, log, fetchedAt: Date.now() };
  } catch (error) {
    throw kaggleApiError(await explainRefusal(credential, notebook, error));
  }
}

/**
 * Kaggle stops a session by its numeric session id, which its kernel responses only sometimes expose. Without
 * one the app is told that plainly instead of pretending a deletion or a new version stopped the run.
 */
export async function requestRunCancel(
  credential: KaggleCredentials,
  notebookRef: string,
  versionLabel: string,
  sessionId: number | null,
): Promise<{ cancelled: boolean; status: KaggleStatus; message: string }> {
  const notebook = ownedNotebook(notebookRef, credential);
  // A run whose id was never seen gets one more look, on both surfaces, before the app is told there is nothing
  // to stop.
  const session = sessionId ?? (await findKernelSessionId(credential, notebook, versionLabel));
  if (!session) {
    throw apiError(
      409,
      "Kaggle can stop a session only by the numeric id it gives a running run, and it gave none for this one. Open the notebook on kaggle.com and use Stop session, or save a new version to replace it.",
    );
  }
  let answer: { cancelled: boolean; message: string };
  try {
    answer = await cancelKernelSession(credential, session);
  } catch (error) {
    throw kaggleApiError(error);
  }
  let status: KaggleStatus = "cancelRequested";
  try {
    status = (await getKernelSessionStatus(credential, notebook, versionLabel)).status;
  } catch {
    // The stop request itself is what counts; a status read afterwards is best effort.
  }
  return { cancelled: answer.cancelled, status, message: answer.message };
}
