// The only place that knows Kaggle's HTTP protocol. It mirrors what the official Kaggle client sends:
// HTTP Basic auth with the username and API key from kaggle.json (or a `KGAT_` bearer token), JSON bodies,
// and the kernel service's own endpoints. Screens and job state never see these details.
//
// Endpoints, per the Kaggle client (kaggle-api 2.x + kagglesdk) and Kaggle's published v1 REST surface:
//   GET  /v1/kernels/list                    verification, current version listing
//   POST /v1/kernels/push                    submit a version (documented REST); RPC SaveKernel as fallback
//   POST /v1/kernels.KernelsApiService/<Method>   version-pinned status, output listing, cancel, kernel pull
//   GET  /v1/kernels/status?userName=&kernelSlug=  documented REST fallback (latest version)
//   GET  /v1/kernels/output?userName=&kernelSlug=  documented REST fallback (latest version)
//   GET  /v1/kernels/logs/stream/<owner>/<slug>    live SSE while running, persisted log once finished
import {
  errorDetail,
  failureMessageOf,
  isKaggleErrorEnvelope,
  normalizeStatus,
  type KaggleStatus,
} from "./kaggle-contract";

const DEFAULT_API_BASE = "https://www.kaggle.com/api";
const REQUEST_TIMEOUT_MS = 20_000;
const LOG_STREAM_TIMEOUT_MS = 15_000;
const MAX_LOG_CHARACTERS = 200_000;
const MAX_OUTPUT_PAGES = 5;
const USER_AGENT = "EmptyFace/1.0 (Kaggle notebook client)";

export interface KaggleCredentials {
  username: string;
  key: string;
}

export type KaggleFailureKind =
  /** Kaggle rejected the credential; the account must reconnect. */
  | "credentials"
  /** The account may not touch this notebook. */
  | "forbidden"
  /** Kaggle answered with an IAM refusal, e.g. "Permission 'kernels.get' was denied". */
  | "permission"
  | "notFound"
  /** The RPC path is not served here; the documented REST path may be. */
  | "missingEndpoint"
  | "rateLimited"
  | "unavailable"
  | "network"
  | "rejected";

export class KaggleFailure extends Error {
  readonly kind: KaggleFailureKind;
  readonly status: number;

  constructor(kind: KaggleFailureKind, status: number, message: string) {
    super(message);
    this.name = "KaggleFailure";
    this.kind = kind;
    this.status = status;
  }
}

export interface KaggleStatusSnapshot {
  status: KaggleStatus;
  failureMessage: string | null;
  sessionId: number | null;
}

export interface KaggleOutputListing {
  files: Array<{ name: string; url: string }>;
  log: string | null;
}

export interface KaggleSubmitResult {
  ref: string;
  versionNumber: number;
  url: string;
}

function apiBase(): string {
  const override = process.env["KAGGLE_API_BASE_URL"];
  return (override?.trim() || DEFAULT_API_BASE).replace(/\/+$/, "");
}

function basicAuth(username: string, key: string): string {
  const bytes = new TextEncoder().encode(`${username}:${key}`);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return `Basic ${btoa(binary)}`;
}

/** Kaggle's newer access tokens are bearer tokens; everything from kaggle.json is a basic-auth pair. */
function authorizationHeader(credentials: KaggleCredentials): string {
  const key = credentials.key.trim();
  return key.startsWith("KGAT_") ? `Bearer ${key}` : basicAuth(credentials.username.trim(), key);
}

interface KaggleRequest {
  method: "GET" | "POST";
  path: string;
  body?: unknown;
  /** Names the operation in an error the app shows, e.g. "checking the run's status". */
  action: string;
  timeoutMs?: number;
  accept?: string;
}

async function send(credentials: KaggleCredentials, request: KaggleRequest): Promise<Response> {
  const headers = new Headers({
    Authorization: authorizationHeader(credentials),
    Accept: request.accept ?? "application/json",
    "User-Agent": USER_AGENT,
  });
  if (request.body !== undefined) headers.set("Content-Type", "application/json");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), request.timeoutMs ?? REQUEST_TIMEOUT_MS);
  try {
    return await fetch(`${apiBase()}${request.path}`, {
      method: request.method,
      headers,
      ...(request.body === undefined ? {} : { body: JSON.stringify(request.body) }),
      signal: controller.signal,
      redirect: "error",
      cache: "no-store",
    });
  } catch (error) {
    if (error instanceof KaggleFailure) throw error;
    throw new KaggleFailure(
      "network",
      0,
      controller.signal.aborted
        ? `Kaggle did not answer while ${request.action}. Try again.`
        : `The server could not reach Kaggle while ${request.action}. Check the connection and try again.`,
    );
  } finally {
    clearTimeout(timer);
  }
}

async function readJson(response: Response): Promise<unknown> {
  const text = await response.text().catch(() => "");
  if (!text) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

// The response's own explanation, if it is a Kaggle answer rather than a proxy page; secrets are stripped.
async function failureOf(
  response: Response,
  request: KaggleRequest,
  credentials: KaggleCredentials,
): Promise<KaggleFailure> {
  const body = await readJson(response);
  const detail = errorDetail(body, credentials.key);
  const status = response.status;
  if (status === 401) {
    return new KaggleFailure(
      "credentials",
      status,
      "Kaggle rejected this API key. Create a new token in Kaggle settings and connect again.",
    );
  }
  if (status === 403) {
    // Kaggle's own IAM refusal ("Permission 'kernels.get' was denied") is a different problem from a notebook
    // this account does not own, and it is worth asking the caller to tell the two apart.
    if (detail && isPermissionRefusal(detail)) {
      return new KaggleFailure(
        "permission",
        status,
        `Kaggle refused access while ${request.action}: ${detail}`,
      );
    }
    return new KaggleFailure(
      "forbidden",
      status,
      detail
        ? `Kaggle refused access while ${request.action}: ${detail}`
        : `Kaggle refused access while ${request.action}. Reconnect your Kaggle key if that notebook is yours, or use one this account owns.`,
    );
  }
  if (status === 405 || (status === 404 && !isKaggleErrorEnvelope(body))) {
    return new KaggleFailure(
      "missingEndpoint",
      status,
      `Kaggle does not serve ${request.action} here.`,
    );
  }
  if (status === 404) {
    return new KaggleFailure(
      "notFound",
      status,
      `Kaggle could not find the notebook while ${request.action}.`,
    );
  }
  if (status === 429) {
    return new KaggleFailure(
      "rateLimited",
      status,
      "Kaggle is rate limiting requests. Wait a minute, then try again.",
    );
  }
  if (status >= 500) {
    return new KaggleFailure(
      "unavailable",
      status,
      `Kaggle is not answering right now. Try again shortly.`,
    );
  }
  return new KaggleFailure(
    "rejected",
    status,
    detail ? `Kaggle rejected ${request.action}: ${detail}` : `Kaggle rejected ${request.action}.`,
  );
}

async function requestJson(
  credentials: KaggleCredentials,
  request: KaggleRequest,
): Promise<unknown> {
  const response = await send(credentials, request);
  if (!response.ok) throw await failureOf(response, request, credentials);
  return readJson(response);
}

/**
 * A surface that will not serve this request at all: not there, not for this key, or gone. Kaggle's internal
 * service surface (`KernelsApiService`) answers an API key like that, where the documented REST paths do not.
 */
function isSurfaceRefusal(error: unknown): error is KaggleFailure {
  return (
    error instanceof KaggleFailure &&
    (error.kind === "missingEndpoint" || error.kind === "forbidden" || error.kind === "notFound")
  );
}

/** Runs the first call; falls back to the second when the first surface refuses to serve the request. */
async function withRestFallback<T>(
  primary: () => Promise<T>,
  fallback: () => Promise<T>,
): Promise<T> {
  try {
    return await primary();
  } catch (error) {
    if (isSurfaceRefusal(error)) return fallback();
    throw error;
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

const SESSION_FIELDS = ["kernelSessionId", "kernel_session_id", "sessionId", "session_id"];

/** Kaggle writes the id as a number in some answers and as a string in others. */
function asSessionId(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) return Math.trunc(value);
  if (typeof value === "string" && /^[0-9]{1,15}$/.test(value.trim())) {
    const parsed = Number(value.trim());
    return parsed > 0 ? parsed : null;
  }
  return null;
}

function sessionIdOf(record: Record<string, unknown> | null): number | null {
  if (!record) return null;
  for (const field of SESSION_FIELDS) {
    const id = asSessionId(record[field]);
    if (id !== null) return id;
  }
  for (const field of ["session", "kernelSession"]) {
    const nested = asRecord(record[field]);
    if (!nested) continue;
    for (const key of ["id", ...SESSION_FIELDS]) {
      const id = asSessionId(nested[key]);
      if (id !== null) return id;
    }
  }
  return null;
}

/** The version an answer is about, when it says so: the documented calls report the newest one. */
function versionNumberIn(record: Record<string, unknown> | null): number | null {
  if (!record) return null;
  const direct = record["versionNumber"] ?? record["currentVersionNumber"];
  if (typeof direct === "number" && Number.isFinite(direct) && direct > 0)
    return Math.trunc(direct);
  const label = record["versionLabel"];
  if (typeof label === "string") {
    const match = /^v?([1-9][0-9]{0,6})$/.exec(label.trim());
    if (match) return Number(match[1]);
  }
  return null;
}

function labelVersion(versionLabel: string | undefined): number | null {
  const match = versionLabel ? /^v([1-9][0-9]{0,6})$/.exec(versionLabel.trim()) : null;
  return match ? Number(match[1]) : null;
}

function statusOf(record: Record<string, unknown> | null): KaggleStatusSnapshot {
  return {
    status: normalizeStatus(record?.["status"]),
    failureMessage: failureMessageOf(record?.["failureMessage"] ?? record?.["failure_message"]),
    sessionId: sessionIdOf(record),
  };
}

/**
 * How many notebooks an answer lists, or null when the answer is not a listing at all.
 *
 * The two Kaggle surfaces disagree: the documented `kernels/list` REST call answers with a bare array, and the
 * `ListKernels` service with `{kernels: [...]}`. An object carrying no list and no message is still an accepted
 * request (a fresh account has no notebooks), so that counts as zero rather than as a refused key.
 */
function listedNotebooks(body: unknown): number | null {
  if (Array.isArray(body)) return body.length;
  const record = asRecord(body);
  if (!record || isKaggleErrorEnvelope(record)) return null;
  for (const field of ["kernels", "items"]) {
    const value = record[field];
    if (Array.isArray(value)) return value.length;
  }
  const explained = "code" in record || "message" in record || "error" in record;
  return explained ? null : 0;
}

/** A 200 that still carries Kaggle's `{code, message}` is its refusal, not a listing. */
function envelopeFailure(
  record: Record<string, unknown>,
  credentials: KaggleCredentials,
): KaggleFailure {
  const code = typeof record["code"] === "number" ? record["code"] : 0;
  const detail = errorDetail(record, credentials.key);
  if (detail && (code === 401 || code === 403) && isPermissionRefusal(detail)) {
    return new KaggleFailure(
      "permission",
      code,
      `Kaggle refused access while checking this API key: ${detail}`,
    );
  }
  if (code === 401 || code === 403) {
    return new KaggleFailure(
      "credentials",
      code,
      "Kaggle rejected this API key. Create a new token in Kaggle settings and connect again.",
    );
  }
  return new KaggleFailure(
    "rejected",
    code,
    detail
      ? `Kaggle rejected checking this API key: ${detail}`
      : "Kaggle rejected checking this API key.",
  );
}

/**
 * A real authenticated Kaggle request: the account's own notebooks. Either Kaggle surface may answer, and only
 * a refusal from Kaggle itself counts as a bad key; an answer EmptyFace cannot read falls through to the other
 * surface and, if both are unreadable, is reported as such instead of blaming the user's token.
 */
export async function verifyKaggleCredentials(
  credentials: KaggleCredentials,
): Promise<{ username: string; hasNotebooks: boolean }> {
  const username = credentials.username.trim();
  const action = "checking this API key";
  const rest: KaggleRequest = {
    method: "GET",
    path: `/v1/kernels/list?user=${encodeURIComponent(username)}&page_size=1&page=1`,
    action,
  };
  const rpc: KaggleRequest = {
    method: "POST",
    path: "/v1/kernels.KernelsApiService/ListKernels",
    body: { user: username, pageSize: 1 },
    action,
  };

  let unreadable = false;
  for (const request of [rest, rpc]) {
    let body: unknown;
    try {
      body = await requestJson(credentials, request);
    } catch (error) {
      // A surface that is not served at all leaves the other one as the only way to ask.
      if (error instanceof KaggleFailure && error.kind === "missingEndpoint") continue;
      throw error;
    }
    const listed = listedNotebooks(body);
    if (listed !== null) {
      // Kaggle's own spelling of the account is the one every later request has to use: the notebooks it
      // answers with carry the owner, while the name typed here is only what the person believed it was.
      const canonical = refsIn(body)?.[0]?.split("/")[0];
      return { username: canonical || username, hasNotebooks: listed > 0 };
    }
    const record = asRecord(body);
    if (record && isKaggleErrorEnvelope(record)) throw envelopeFailure(record, credentials);
    unreadable = true;
  }
  if (unreadable) {
    throw new KaggleFailure(
      "unavailable",
      502,
      "Kaggle answered the key check with a page EmptyFace could not read. Try again, then create a new token in Kaggle settings if it keeps happening.",
    );
  }
  throw new KaggleFailure(
    "missingEndpoint",
    405,
    "Kaggle does not serve checking this API key here.",
  );
}

/** Kaggle's IAM refusal names the permission it wanted, which is about the key, not about the notebook. */
function isPermissionRefusal(detail: string): boolean {
  return /permission\s+'?[a-z.]+'?\s+was denied|was denied/i.test(detail);
}

/** `owner/slug` refs in a list answer, whichever shape Kaggle sends; null when the page is not a listing. */
function refsIn(body: unknown): string[] | null {
  const items = Array.isArray(body) ? body : asRecord(body)?.["kernels"];
  if (!Array.isArray(items)) return null;
  const refs: string[] = [];
  for (const item of items) {
    const kernel = asRecord(item);
    if (!kernel) continue;
    const ref = typeof kernel["ref"] === "string" ? kernel["ref"].toLowerCase() : "";
    if (ref.includes("/")) {
      refs.push(ref);
      continue;
    }
    const author = typeof kernel["author"] === "string" ? kernel["author"].toLowerCase() : "";
    const slug = typeof kernel["slug"] === "string" ? kernel["slug"].toLowerCase() : "";
    if (author && slug) refs.push(`${author}/${slug}`);
  }
  return refs;
}

const LIST_PAGE_SIZE = 100;
const LIST_MAX_PAGES = 3;

/**
 * The notebooks Kaggle lists, as `owner/slug` refs. The documented list call is the surface a key that can push
 * also uses, so it is the one place to check whether a notebook still exists. Passing no `user` asks for the
 * account the key belongs to, which is how a name that does not match the key can be spotted.
 *
 * Answers null when Kaggle's page cannot be read, or when the page holds entries this code cannot name — an
 * unreadable answer must never be mistaken for "this notebook does not exist".
 */
export async function listNotebookRefs(
  credentials: KaggleCredentials,
  user?: string,
): Promise<string[] | null> {
  const wanted = (user ?? "").trim();
  const refs: string[] = [];
  for (let page = 1; page <= LIST_MAX_PAGES; page += 1) {
    const query = `page_size=${LIST_PAGE_SIZE}&page=${page}${wanted ? `&user=${encodeURIComponent(wanted)}` : ""}`;
    const body = await requestJson(credentials, {
      method: "GET",
      path: `/v1/kernels/list?${query}`,
      action: "listing the account's notebooks",
    });
    const pageRefs = refsIn(body);
    if (pageRefs === null) return null;
    refs.push(...pageRefs);
    const items = Array.isArray(body)
      ? body
      : (asRecord(body)?.["kernels"] as unknown[] | undefined);
    if (!Array.isArray(items) || items.length < LIST_PAGE_SIZE) break;
  }
  // Entries that carry no name would make every later comparison a false negative.
  return refs;
}

/**
 * Status of one submitted version.
 *
 * The documented status call reports the notebook's newest version, so it is asked first: it is the surface an
 * API key is meant to use, and polling it costs one request. When its answer is about a later version than the
 * one being followed, the service call takes a version label and is asked for the exact run; if Kaggle will not
 * report an old version at all, that is said plainly instead of showing another run's state as this one's.
 */
export async function getKernelSessionStatus(
  credentials: KaggleCredentials,
  notebook: { owner: string; slug: string },
  versionLabel?: string,
): Promise<KaggleStatusSnapshot> {
  const action = "checking the run's status";
  const pinned = labelVersion(versionLabel);
  let newest: Record<string, unknown> | null = null;
  try {
    const body = await requestJson(credentials, {
      method: "GET",
      path: `/v1/kernels/status?userName=${encodeURIComponent(notebook.owner)}&kernelSlug=${encodeURIComponent(notebook.slug)}`,
      action,
    });
    newest = asRecord(body);
  } catch (error) {
    // "No such notebook" is Kaggle having answered, not the surface refusing; only the second case asks again.
    if (error instanceof KaggleFailure && error.kind === "notFound") throw error;
    if (!isSurfaceRefusal(error)) throw error;
  }
  const reported = versionNumberIn(newest);
  const newestIsOurs = pinned === null || reported === null || reported === pinned;
  if (newest && newestIsOurs) return statusOf(newest);

  try {
    const body = await requestJson(credentials, {
      method: "POST",
      path: "/v1/kernels.KernelsApiService/GetKernelSessionStatus",
      body: {
        userName: notebook.owner,
        kernelSlug: notebook.slug,
        ...(versionLabel ? { versionLabel } : {}),
      },
      action,
    });
    return statusOf(asRecord(body));
  } catch (error) {
    if (newest) {
      throw new KaggleFailure(
        "forbidden",
        409,
        `Kaggle reports only the newest version of a notebook by API, and ${versionLabel} is no longer the newest. Open the notebook to see that run.`,
      );
    }
    throw error;
  }
}

/** The notebook's current version number; the push response normally carries it, this covers a terse answer. */
export async function getCurrentVersionNumber(
  credentials: KaggleCredentials,
  notebook: { owner: string; slug: string },
): Promise<number | null> {
  const body = await withRestFallback(
    () =>
      requestJson(credentials, {
        method: "POST",
        path: "/v1/kernels.KernelsApiService/GetKernel",
        body: { userName: notebook.owner, kernelSlug: notebook.slug },
        action: "reading the notebook",
      }),
    () =>
      requestJson(credentials, {
        method: "GET",
        path: `/v1/kernels/list?user=${encodeURIComponent(notebook.owner)}&page_size=50&page=1`,
        action: "reading the notebook",
      }),
  );
  const metadata = asRecord(asRecord(body)?.["metadata"]);
  const direct = metadata?.["currentVersionNumber"];
  if (typeof direct === "number" && direct > 0) return Math.trunc(direct);
  // The list call answers with a bare array; the service call wraps the same entries in `kernels`.
  const kernels = Array.isArray(body) ? body : asRecord(body)?.["kernels"];
  if (Array.isArray(kernels)) {
    for (const item of kernels) {
      const kernel = asRecord(item);
      if (!kernel) continue;
      const slug = typeof kernel["slug"] === "string" ? kernel["slug"].toLowerCase() : "";
      const version = kernel["currentVersionNumber"] ?? kernel["current_version_number"];
      if (slug === notebook.slug && typeof version === "number" && version > 0)
        return Math.trunc(version);
    }
  }
  return null;
}

export interface KaggleSubmitSpec {
  notebook: { owner: string; slug: string };
  title: string;
  code: string;
  language: "python" | "r";
  kernelType: "script" | "notebook";
  accelerator: "cpu" | "gpu" | "tpu";
  internet: boolean;
  sessionTimeoutSeconds: number;
  datasetSources: string[];
}

function pushBody(spec: KaggleSubmitSpec): Record<string, unknown> {
  const pushesGpu = spec.accelerator === "gpu";
  const pushesTpu = spec.accelerator === "tpu";
  return {
    slug: `${spec.notebook.owner}/${spec.notebook.slug}`,
    newTitle: spec.title,
    text: spec.code,
    language: spec.language,
    kernelType: spec.kernelType,
    isPrivate: true,
    enableGpu: pushesGpu,
    enableTpu: pushesTpu,
    enableInternet: spec.internet,
    datasetDataSources: spec.datasetSources,
    sessionTimeoutSeconds: spec.sessionTimeoutSeconds,
    // The CLI sends machineShape beside the deprecated GPU/TPU flags; `undefined` leaves Kaggle's default CPU.
    ...(pushesGpu ? { machineShape: "NvidiaTeslaT4" } : {}),
    ...(pushesTpu ? { machineShape: "Tpu1VmV38" } : {}),
  };
}

/** Pushes a new notebook version, which queues a run unless the response reports a rejection. */
export async function submitKernelVersion(
  credentials: KaggleCredentials,
  spec: KaggleSubmitSpec,
): Promise<KaggleSubmitResult> {
  const body = pushBody(spec);
  const action = "submitting the notebook run";
  const answer = await withRestFallback(
    () => requestJson(credentials, { method: "POST", path: "/v1/kernels/push", body, action }),
    () =>
      requestJson(credentials, {
        method: "POST",
        path: "/v1/kernels.KernelsApiService/SaveKernel",
        body,
        action,
      }),
  );
  const record = asRecord(answer);
  if (!record)
    throw new KaggleFailure("rejected", 502, "Kaggle did not return the submitted version.");
  const rejection = errorDetail({ error: record["error"] }, credentials.key);
  if (rejection) throw new KaggleFailure("rejected", 422, rejection);
  const invalid = [
    "invalidTags",
    "invalidDatasetSources",
    "invalidKernelSources",
    "invalidModelSources",
  ]
    .map((field) => {
      const value = record[field];
      return Array.isArray(value) && value.length > 0 ? `${field}: ${value.join(", ")}` : null;
    })
    .filter((item): item is string => Boolean(item));
  if (invalid.length > 0) {
    throw new KaggleFailure(
      "rejected",
      422,
      `Kaggle rejected part of the run: ${invalid.join("; ")}`,
    );
  }
  const versionNumber =
    typeof record["versionNumber"] === "number" ? Math.trunc(record["versionNumber"]) : 0;
  const ref =
    typeof record["ref"] === "string" && record["ref"]
      ? record["ref"]
      : `${spec.notebook.owner}/${spec.notebook.slug}`;
  return {
    ref,
    versionNumber: versionNumber > 0 ? versionNumber : 0,
    url: typeof record["url"] === "string" ? record["url"] : "",
  };
}

/** Output metadata for one version: the files Kaggle keeps plus the persisted execution log. */
export async function listKernelSessionOutput(
  credentials: KaggleCredentials,
  notebook: { owner: string; slug: string },
  versionLabel?: string,
): Promise<KaggleOutputListing> {
  const files: Array<{ name: string; url: string }> = [];
  let log: string | null = null;
  let pageToken: string | undefined;
  for (let page = 0; page < MAX_OUTPUT_PAGES; page += 1) {
    const request: KaggleRequest = versionLabel
      ? {
          method: "POST",
          path: "/v1/kernels.KernelsApiService/ListKernelSessionOutput",
          body: {
            userName: notebook.owner,
            kernelSlug: notebook.slug,
            versionLabel,
            pageSize: 100,
            ...(pageToken ? { pageToken } : {}),
          },
          action: "listing the run's files",
        }
      : {
          method: "GET",
          path: `/v1/kernels/output?userName=${encodeURIComponent(notebook.owner)}&kernelSlug=${encodeURIComponent(notebook.slug)}&pageSize=100${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ""}`,
          action: "listing the run's files",
        };
    const fallback: KaggleRequest = {
      method: "GET",
      path: `/v1/kernels/output?userName=${encodeURIComponent(notebook.owner)}&kernelSlug=${encodeURIComponent(notebook.slug)}&pageSize=100${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ""}`,
      action: request.action,
    };
    const answer = await withRestFallback(
      () => requestJson(credentials, request),
      () => requestJson(credentials, fallback),
    );
    const record = asRecord(answer);
    if (!record) break;
    const listed = record["files"];
    if (Array.isArray(listed)) {
      for (const item of listed) {
        const file = asRecord(item);
        const name = typeof file?.["fileName"] === "string" ? file["fileName"] : "";
        const url = typeof file?.["url"] === "string" ? file["url"] : "";
        if (name && url) files.push({ name, url });
      }
    }
    if (log === null && typeof record["log"] === "string" && record["log"]) log = record["log"];
    const next = record["nextPageToken"];
    if (typeof next !== "string" || !next) break;
    pageToken = next;
  }
  return { files, log };
}

const LOG_STREAM_END = "END_OF_LOG";

function logTextFromEvents(events: Array<Record<string, unknown>>): string {
  return events
    .map((event) => (typeof event["data"] === "string" ? event["data"] : JSON.stringify(event)))
    .join("\n");
}

/** The stream endpoint answers SSE while a session runs and a JSON blob once it is done; both carry `data`. */
function parseLogPayload(body: string): string {
  const trimmed = body.trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("[")) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (Array.isArray(parsed)) {
        const events = parsed
          .map(asRecord)
          .filter((item): item is Record<string, unknown> => Boolean(item));
        if (events.length > 0) return logTextFromEvents(events);
      }
    } catch {
      // Not JSON; fall through to the line reader.
    }
  }
  const lines: string[] = [];
  for (const rawLine of body.split(/\r?\n/)) {
    if (!rawLine.startsWith("data:")) continue;
    const payload = rawLine.slice(5).trim();
    if (!payload) continue;
    if (payload === LOG_STREAM_END) break;
    if (payload.startsWith("{")) {
      try {
        const record = asRecord(JSON.parse(payload) as unknown);
        if (record && typeof record["data"] === "string") {
          lines.push(record["data"]);
          continue;
        }
      } catch {
        // Not JSON; keep the raw payload below.
      }
    }
    lines.push(payload);
  }
  return lines.length > 0 ? lines.join("\n") : body;
}

/** Execution log for one version. Works while the run is live and after it finishes. */
export async function fetchKernelLog(
  credentials: KaggleCredentials,
  notebook: { owner: string; slug: string },
  versionLabel?: string,
): Promise<string> {
  const query = versionLabel ? `?versionLabel=${encodeURIComponent(versionLabel)}` : "";
  const response = await send(credentials, {
    method: "GET",
    path: `/v1/kernels/logs/stream/${encodeURIComponent(notebook.owner)}/${encodeURIComponent(notebook.slug)}${query}`,
    action: "reading the run's log",
    timeoutMs: LOG_STREAM_TIMEOUT_MS,
    accept: "text/event-stream, application/json, text/plain",
  });
  if (!response.ok)
    throw await failureOf(
      response,
      { method: "GET", path: "", action: "reading the run's log" },
      credentials,
    );
  const text = await readCapped(response, MAX_LOG_CHARACTERS);
  return parseLogPayload(text);
}

async function readCapped(response: Response, limit: number): Promise<string> {
  const body = response.body;
  if (!body) return (await response.text()).slice(0, limit);
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      text += decoder.decode(value, { stream: true });
      if (text.length >= limit) {
        await reader.cancel().catch(() => undefined);
        break;
      }
    }
  } catch {
    // A dropped stream still leaves the log lines already received.
  }
  return (text + decoder.decode()).slice(0, limit);
}

/**
 * The numeric id Kaggle needs to stop a session, looked for only when one is actually needed: the documented
 * status call rarely carries one, the version-pinned service call sometimes does, and neither is worth asking on
 * every poll.
 */
export async function findKernelSessionId(
  credentials: KaggleCredentials,
  notebook: { owner: string; slug: string },
  versionLabel?: string,
): Promise<number | null> {
  const action = "looking for the run's session";
  const requests: KaggleRequest[] = [
    {
      method: "POST",
      path: "/v1/kernels.KernelsApiService/GetKernelSessionStatus",
      body: {
        userName: notebook.owner,
        kernelSlug: notebook.slug,
        ...(versionLabel ? { versionLabel } : {}),
      },
      action,
    },
    {
      method: "GET",
      path: `/v1/kernels/status?userName=${encodeURIComponent(notebook.owner)}&kernelSlug=${encodeURIComponent(notebook.slug)}`,
      action,
    },
  ];
  for (const request of requests) {
    try {
      const id = sessionIdOf(asRecord(await requestJson(credentials, request)));
      if (id !== null) return id;
    } catch (error) {
      if (!isSurfaceRefusal(error)) throw error;
    }
  }
  return null;
}

/**
 * Kaggle's kernel service can cancel a session, but only by the numeric session id, and its public responses
 * do not reliably expose one. Called only when a session id is known; otherwise the app says so plainly.
 */
export async function cancelKernelSession(
  credentials: KaggleCredentials,
  sessionId: number,
): Promise<{ cancelled: boolean; message: string }> {
  const body = await requestJson(credentials, {
    method: "POST",
    path: "/v1/kernels.KernelsApiService/CancelKernelSession",
    body: { kernelSessionId: sessionId },
    action: "stopping the run",
  });
  const record = asRecord(body);
  const rejection = errorDetail({ error: record?.["errorMessage"] }, credentials.key);
  return rejection
    ? { cancelled: false, message: `Kaggle did not stop the run: ${rejection}` }
    : { cancelled: true, message: "Kaggle accepted the stop request." };
}
