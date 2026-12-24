// lovable-skill: expo-backend-api@14. Generated from src/routes/api/public/ by `bun run gen:api`; do not edit.
import { api, setTokenProvider } from "./lovable-api";
import { getAccessToken } from "./api-auth";

export { ApiError } from "./lovable-api";

setTokenProvider(getAccessToken);

// An enum value in a response that this build was not generated with reaches screens as this literal.
export const UNKNOWN_ENUM_VALUE = "__unknown__";

interface EnumShape {
  enum?: unknown[];
  props?: Record<string, EnumShape>;
  items?: EnumShape;
  anyOf?: Record<string, EnumShape>;
}

function _knownEnums(value: unknown, shape: EnumShape): unknown {
  if (shape.enum) return shape.enum.includes(value) ? value : UNKNOWN_ENUM_VALUE;
  if (shape.anyOf) {
    const branch = shape.anyOf[value === null ? "null" : Array.isArray(value) ? "array" : typeof value];
    return branch ? _knownEnums(value, branch) : value;
  }
  if (Array.isArray(value)) {
    const items = shape.items;
    return items ? value.map((item) => _knownEnums(item, items)) : value;
  }
  if (value !== null && typeof value === "object" && shape.props) {
    const record = value as Record<string, unknown>;
    for (const [key, prop] of Object.entries(shape.props)) {
      if (Object.prototype.hasOwnProperty.call(record, key)) record[key] = _knownEnums(record[key], prop);
    }
  }
  return value;
}

export interface CancelKaggleJobInput {
  credential: {
    username: string;
    key: string;
  };
  notebookRef: string;
  versionLabel: string;
  sessionId: number | null;
}
export interface CancelKaggleJobOutput {
  cancelled: boolean;
  status:
    | "queued"
    | "running"
    | "complete"
    | "error"
    | "cancelRequested"
    | "cancelAcknowledged"
    | "newScript"
    | "unknown"
    | "__unknown__";
  message: string;
}
/** Asks Kaggle to stop a running session when its session id is known; reports when Kaggle cannot. */
export function cancelKaggleJob(input: CancelKaggleJobInput): Promise<CancelKaggleJobOutput> {
  return api.post<CancelKaggleJobOutput>(`/api/public/kaggle/jobs/cancel`, input).then((data) => _knownEnums(data, {"props":{"status":{"enum":["queued","running","complete","error","cancelRequested","cancelAcknowledged","newScript","unknown"]}}}) as CancelKaggleJobOutput);
}

export interface ConnectKaggleAccountInput {
  credential: {
    username: string;
    key: string;
  };
}
export interface ConnectKaggleAccountOutput {
  username: string;
  hasNotebooks: boolean;
  checkedAt: number;
}
/** Checks a pasted Kaggle API key with a real Kaggle request and reports the account it belongs to. */
export function connectKaggleAccount(input: ConnectKaggleAccountInput): Promise<ConnectKaggleAccountOutput> {
  return api.post<ConnectKaggleAccountOutput>(`/api/public/kaggle`, input);
}

export interface DeleteAccountOutput {
  deleted: boolean;
}
/** Deletes the signed-in user's synced conversations and then their account. */
export function deleteAccount(): Promise<DeleteAccountOutput> {
  return api.delete<DeleteAccountOutput>(`/api/public/account`);
}

export interface DisconnectKaggleAccountOutput {
  disconnected: boolean;
}
/** Drops the server's short-lived copies of this user's submissions; the phone deletes the key itself. */
export function disconnectKaggleAccount(): Promise<DisconnectKaggleAccountOutput> {
  return api.delete<DisconnectKaggleAccountOutput>(`/api/public/kaggle`);
}

export interface GetKaggleJobLogsInput {
  credential: {
    username: string;
    key: string;
  };
  notebookRef: string;
  versionLabel: string;
}
export interface GetKaggleJobLogsOutput {
  jobId: string;
  versionLabel: string;
  log: string;
  truncated: boolean;
  fetchedAt: number;
}
/** Execution log of one run of the caller's own notebook, live while it runs and after it ends. */
export function getKaggleJobLogs(input: GetKaggleJobLogsInput): Promise<GetKaggleJobLogsOutput> {
  return api.post<GetKaggleJobLogsOutput>(`/api/public/kaggle/jobs/logs`, input);
}

export interface GetKaggleJobOutputsInput {
  credential: {
    username: string;
    key: string;
  };
  notebookRef: string;
  versionLabel: string;
}
export interface GetKaggleJobOutputsOutput {
  jobId: string;
  versionLabel: string;
  /**
   * @maxItems 200
   */
  files: {
    name: string;
    url: string;
  }[];
  log: string | null;
  fetchedAt: number;
}
/** Files one run produced, with Kaggle's short-lived download links, plus its persisted log. */
export function getKaggleJobOutputs(input: GetKaggleJobOutputsInput): Promise<GetKaggleJobOutputsOutput> {
  return api.post<GetKaggleJobOutputsOutput>(`/api/public/kaggle/jobs/outputs`, input);
}

export interface GetKaggleJobStatusInput {
  credential: {
    username: string;
    key: string;
  };
  notebookRef: string;
  versionLabel: string;
}
export interface GetKaggleJobStatusOutput {
  jobId: string;
  versionLabel: string;
  status:
    | "queued"
    | "running"
    | "complete"
    | "error"
    | "cancelRequested"
    | "cancelAcknowledged"
    | "newScript"
    | "unknown"
    | "__unknown__";
  failureMessage: string | null;
  sessionId: number | null;
  checkedAt: number;
}
/** Current Kaggle status of one run of the caller's own notebook, pinned to its version. */
export function getKaggleJobStatus(input: GetKaggleJobStatusInput): Promise<GetKaggleJobStatusOutput> {
  return api.post<GetKaggleJobStatusOutput>(`/api/public/kaggle/jobs/status`, input).then((data) => _knownEnums(data, {"props":{"status":{"enum":["queued","running","complete","error","cancelRequested","cancelAcknowledged","newScript","unknown"]}}}) as GetKaggleJobStatusOutput);
}

export interface ListConversationsInput {
  offset?: number;
}
export interface ListConversationsOutput {
  conversations: {
    id: string;
    title: string;
    createdAt: number;
    updatedAt: number;
    /**
     * @maxItems 2000
     */
    messages: {
      id: string;
      role: "user" | "assistant" | "__unknown__";
      content: string;
      status: "complete" | "failed" | "__unknown__";
      createdAt: number;
    }[];
  }[];
  nextOffset: number | null;
}
/** One page of the signed-in user's conversations with their messages, newest first. */
export function listConversations(input: ListConversationsInput = {}): Promise<ListConversationsOutput> {
  return api.get<ListConversationsOutput>(`/api/public/conversations` + "?input=" + encodeURIComponent(JSON.stringify(input))).then((data) => _knownEnums(data, {"props":{"conversations":{"items":{"props":{"messages":{"items":{"props":{"role":{"enum":["user","assistant"]},"status":{"enum":["complete","failed"]}}}}}}}}}) as ListConversationsOutput);
}

export interface SaveConversationInput {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  /**
   * @maxItems 2000
   */
  messages: {
    id: string;
    role: "user" | "assistant";
    content: string;
    status: "complete" | "failed";
    createdAt: number;
  }[];
}
export interface SaveConversationOutput {
  saved: boolean;
  updatedAt: number;
}
/** Stores one conversation and its messages for the signed-in user; a newer stored copy is kept. */
export function saveConversation(input: SaveConversationInput): Promise<SaveConversationOutput> {
  const { id, ...rest } = input;
  return api.put<SaveConversationOutput>(`/api/public/conversations/${encodeURIComponent(String(id))}`, rest);
}

export interface SubmitKaggleJobInput {
  credential: {
    username: string;
    key: string;
  };
  idempotencyKey: string;
  run: {
    notebookRef: string;
    title: string;
    code: string;
    language: "python" | "r";
    kernelType: "script" | "notebook";
    accelerator: "cpu" | "gpu" | "tpu";
    internet: boolean;
    sessionTimeoutSeconds: number;
    /**
     * @maxItems 10
     */
    datasetSources: string[];
  };
}
export interface SubmitKaggleJobOutput {
  job: {
    jobId: string;
    username: string;
    notebookRef: string;
    notebookUrl: string;
    title: string;
    versionLabel: string;
    versionNumber: number;
    status:
      | "queued"
      | "running"
      | "complete"
      | "error"
      | "cancelRequested"
      | "cancelAcknowledged"
      | "newScript"
      | "unknown"
      | "__unknown__";
    failureMessage: string | null;
    submittedAt: number;
    completedAt: number | null;
    sessionId: number | null;
  };
  duplicate: boolean;
}
/** Pushes one notebook version to the caller's own Kaggle account and returns the run to track. */
export function submitKaggleJob(input: SubmitKaggleJobInput): Promise<SubmitKaggleJobOutput> {
  return api.post<SubmitKaggleJobOutput>(`/api/public/kaggle/jobs`, input).then((data) => _knownEnums(data, {"props":{"job":{"props":{"status":{"enum":["queued","running","complete","error","cancelRequested","cancelAcknowledged","newScript","unknown"]}}}}}) as SubmitKaggleJobOutput);
}
