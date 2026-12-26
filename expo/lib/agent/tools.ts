// The Kaggle commands the in-app model may call, and what each one answers. Everything here is pure: the tools
// describe themselves in the shape an OpenAI-compatible endpoint expects, validate the model's arguments, and
// hand the work to a runtime the app supplies. No credential exists in this module's world, so none can leak
// into a prompt, an argument, or a reply.
import type { ToolSpec } from "../chat-api-core";
import {
  MAX_DATASET_SOURCES,
  normalizeDatasetRef,
  slugForTitle,
  statusLabel,
  type KaggleJobStatus,
} from "../kaggle";

import { findModel, MODEL_PRESETS } from "../models/registry";
import type { TaskRef } from "../tasks/contract";
import { buildManifest, imageParams, videoParams, type TaskParams } from "../tasks/manifest";
import { presetNotebook } from "../tasks/runner";
import type { KaggleAgentSnapshot } from "./prompt";

export const KAGGLE_TOOL_NAMES = [
  "kaggle_status",
  "kaggle_create_and_run_notebook",
  "kaggle_get_job_status",
  "kaggle_get_job_logs",
  "kaggle_list_and_download_outputs",
  "kaggle_cancel_job",
  "kaggle_run_preset",
] as const;

export type KaggleToolName = (typeof KAGGLE_TOOL_NAMES)[number];

export type AgentTone = "info" | "success" | "warning" | "error";

/** The small card the chat shows beside the reply for each command the agent ran. */
export interface AgentEvent {
  tone: AgentTone;
  title: string;
  detail?: string;
  /** In-app destination, e.g. `/kaggle-job?jobId=…`; absent when there is nothing to open. */
  href?: string;
}

/** What a tool hands back: text the model reads, and the card the person sees. */
export interface ToolOutcome {
  content: string;
  event: AgentEvent;
}

export interface CreateNotebookRequest {
  notebookRef: string;
  title: string;
  code: string;
  language: "python" | "r";
  kernelType: "script" | "notebook";
  accelerator: "cpu" | "gpu" | "tpu";
  internet: boolean;
  sessionTimeoutSeconds: number;
  datasetSources: string[];
  /** Present when the run was started from a preset; the job keeps it for the task card. */
  task?: TaskRef;
}

export interface CreatedRun {
  jobId: string;
  title: string;
  status: KaggleJobStatus;
  versionLabel: string;
  notebookUrl: string;
  /** True when an identical submission was already made, so no second version was queued. */
  duplicate: boolean;
}

export interface JobStatusView {
  jobId: string;
  title: string;
  status: KaggleJobStatus;
  versionLabel: string;
  failureMessage: string | null;
  sessionId: number | null;
  checkedAt: number;
  notebookUrl: string;
}

export interface JobLogsView {
  jobId: string;
  status: KaggleJobStatus;
  log: string;
  truncated: boolean;
  failureMessage: string | null;
}

export interface SavedOutputsView {
  jobId: string;
  files: Array<{ name: string; bytes: number }>;
  saved: number;
  /** Files Kaggle listed but the device could not keep, with the reason. */
  skipped: string[];
}

export interface CancelView {
  jobId: string;
  cancelled: boolean;
  status: KaggleJobStatus;
  message: string;
  sessionId: number | null;
  notebookUrl: string;
}

/**
 * The app side of the tools. The chat screen supplies this from its own state and the Kaggle client; the tests
 * supply a fake. Nothing in this interface carries a credential, by design.
 */
export interface KaggleToolRuntime {
  snapshot(): Promise<KaggleAgentSnapshot>;
  createAndRun(request: CreateNotebookRequest): Promise<CreatedRun>;
  jobStatus(jobId: string): Promise<JobStatusView>;
  jobLogs(jobId: string): Promise<JobLogsView>;
  saveOutputs(jobId: string, save: boolean): Promise<SavedOutputsView>;
  cancel(jobId: string): Promise<CancelView>;
}

export const KAGGLE_TOOL_SPECS: ToolSpec[] = [
  {
    type: "function",
    function: {
      name: "kaggle_status",
      description:
        "Report whether the person's Kaggle account is connected, which account it is, and the notebook runs this app is tracking (with their status).",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
  },
  {
    type: "function",
    function: {
      name: "kaggle_create_and_run_notebook",
      description:
        "Create a notebook on the connected Kaggle account, or push a new version of it, and start execution. Returns the job id used by the other Kaggle tools.",
      parameters: {
        type: "object",
        properties: {
          title: {
            type: "string",
            description:
              "Notebook title, at least five characters. Also becomes the notebook's address.",
          },
          code: {
            type: "string",
            description:
              "The whole notebook script (Python or R). Self-contained; read attached datasets from /kaggle/input/<owner>/<dataset-name>/.",
          },
          language: { type: "string", enum: ["python", "r"], description: "Defaults to python." },
          accelerator: {
            type: "string",
            enum: ["cpu", "gpu", "tpu"],
            description: "Hardware for the run. Use gpu or tpu only when the work needs it.",
          },
          internet: {
            type: "boolean",
            description: "Whether the notebook may reach the network. Defaults to true.",
          },
          minutes: {
            type: "integer",
            minimum: 1,
            maximum: 540,
            description: "Wall-clock limit for the run in minutes. Defaults to 20.",
          },
          notebookSlug: {
            type: "string",
            description:
              "Address of the notebook under the account, lowercase with dashes. Defaults to a slug of the title.",
          },
          datasetSources: {
            type: "array",
            items: { type: "string" },
            maxItems: MAX_DATASET_SOURCES,
            description:
              "Existing datasets to attach, each as owner/dataset-slug. Attaching only: this account's datasets are never created, edited or deleted.",
          },
        },
        required: ["code"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "kaggle_get_job_status",
      description:
        "Ask Kaggle for the current status of one run. Call it after starting a run, and again to follow it.",
      parameters: {
        type: "object",
        properties: {
          jobId: { type: "string", description: "The job id, in the form owner/notebook#vN." },
        },
        required: ["jobId"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "kaggle_get_job_logs",
      description:
        "Fetch a run's execution log and read the interesting part: errors, metrics, or the printed output.",
      parameters: {
        type: "object",
        properties: {
          jobId: { type: "string", description: "The job id, in the form owner/notebook#vN." },
          tailLines: {
            type: "integer",
            minimum: 10,
            maximum: 200,
            description: "How many of the newest log lines to read. Defaults to 80.",
          },
        },
        required: ["jobId"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "kaggle_list_and_download_outputs",
      description:
        "List the files a run produced and, unless told otherwise, save them to the person's Library on this device.",
      parameters: {
        type: "object",
        properties: {
          jobId: { type: "string", description: "The job id, in the form owner/notebook#vN." },
          save: {
            type: "boolean",
            description:
              "Set false to only list the files without downloading them. Defaults to true.",
          },
        },
        required: ["jobId"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "kaggle_cancel_job",
      description:
        "Stop a queued or running job when Kaggle has given a session id for it. When it has not, the tool says so and points at the notebook page instead of pretending.",
      parameters: {
        type: "object",
        properties: {
          jobId: { type: "string", description: "The job id, in the form owner/notebook#vN." },
        },
        required: ["jobId"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "kaggle_run_preset",
      description:
        "Start an image or video from a curated model preset on the connected Kaggle account. Use this instead of writing diffusion code yourself: the app generates the notebook, its parameters, and its stage lines.",
      parameters: {
        type: "object",
        properties: {
          preset: {
            type: "string",
            enum: MODEL_PRESETS.map((item) => item.id),
            description:
              "The preset id. Both presets are experimental until a verified run exists.",
          },
          prompt: {
            type: "string",
            description: "What to make, in the person's words. One or two sentences works best.",
          },
          aspect: {
            type: "string",
            enum: ["1:1", "16:9", "9:16", "4:3", "3:4"],
            description: "Frame shape. Images default to 1:1, videos to 16:9.",
          },
          count: {
            type: "integer",
            minimum: 1,
            maximum: 4,
            description: "Images to make, 1 to 4. Image presets only.",
          },
          seconds: {
            type: "integer",
            minimum: 2,
            maximum: 5,
            description: "Video length in seconds. Video presets only.",
          },
          minutes: {
            type: "integer",
            minimum: 1,
            maximum: 540,
            description: "Wall-clock limit for the run. Defaults to 30 for image, 60 for video.",
          },
        },
        required: ["preset", "prompt"],
        additionalProperties: false,
      },
    },
  },
];

/** How many tool rounds one reply may run before the model has to answer with what it has. */
export const MAX_TOOL_ROUNDS = 4;

const MAX_LOG_LINES = 200;
const MAX_TOOL_TEXT = 4_000;

type Parsed<T> = { ok: true; value: T } | { ok: false; message: string };

function argsOf(raw: string): Parsed<Record<string, unknown>> {
  const text = raw.trim();
  if (!text) return { ok: true, value: {} };
  let value: unknown;
  try {
    value = JSON.parse(text) as unknown;
  } catch {
    return { ok: false, message: "The arguments were not valid JSON." };
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { ok: false, message: "The arguments must be a JSON object." };
  }
  return { ok: true, value: value as Record<string, unknown> };
}

function stringArg(record: Record<string, unknown>, field: string): string | null {
  const value = record[field];
  return typeof value === "string" ? value : null;
}

function booleanArg(record: Record<string, unknown>, field: string, fallback: boolean): boolean {
  const value = record[field];
  return typeof value === "boolean" ? value : fallback;
}

function numberArg(record: Record<string, unknown>, field: string): number | null {
  const value = record[field];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function jobIdArg(record: Record<string, unknown>): Parsed<string> {
  const raw = stringArg(record, "jobId")?.trim();
  if (!raw) return { ok: false, message: "jobId is required, in the form owner/notebook#vN." };
  if (!/^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+#v[1-9][0-9]{0,6}$/.test(raw)) {
    return {
      ok: false,
      message: "jobId must look like owner/notebook#vN. Use kaggle_status to find it.",
    };
  }
  return { ok: true, value: raw };
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, Math.trunc(value)));
}

function tailLines(text: string, lines: number): { text: string; truncated: boolean } {
  const all = text.split("\n");
  if (all.length <= lines) return { text: text.trimEnd(), truncated: false };
  return { text: all.slice(-lines).join("\n").trimEnd(), truncated: true };
}

/**
 * Removes anything that reads like a Kaggle credential before text is handed to the model. The app never passes a
 * key in, so this is a second line of defence: an error from deeper down must not echo a token into a chat.
 */
export function redactSecrets(text: string): string {
  return text
    .replace(/KGAT_[A-Za-z0-9_-]{6,}/g, "[redacted]")
    .replace(/\b[A-Fa-f0-9]{32,}\b/g, "[redacted]")
    .replace(/((?:api[_-]?key|token|secret)\s*[:=]\s*)\S+/gi, "$1[redacted]");
}

function limit(text: string): string {
  const clean = redactSecrets(text);
  return clean.length <= MAX_TOOL_TEXT ? clean : `${clean.slice(0, MAX_TOOL_TEXT - 1)}…`;
}

function statusLine(status: KaggleJobStatus, failureMessage: string | null): string {
  const label = statusLabel(status).label;
  return failureMessage ? `${label} — ${failureMessage}` : label;
}

function sizeLabel(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "size unknown";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

async function kaggleStatus(runtime: KaggleToolRuntime): Promise<ToolOutcome> {
  const snapshot = await runtime.snapshot();
  if (!snapshot.connected || !snapshot.username) {
    return {
      content:
        "Kaggle compute is not connected on this device. The person connects it in Profile → Kaggle compute with a token from kaggle.com/settings/api. Nothing can be run until then.",
      event: {
        tone: "warning",
        title: "Kaggle not connected",
        detail: "Connect it in Profile → Kaggle compute.",
        href: "/kaggle",
      },
    };
  }
  const lines = [`Connected as @${snapshot.username}.`];
  lines.push(
    snapshot.activeRuns > 0
      ? `${snapshot.activeRuns} run${snapshot.activeRuns === 1 ? " is" : "s are"} in progress.`
      : "No run is in progress.",
  );
  if (snapshot.runs.length > 0) {
    lines.push("Tracked runs (newest first):");
    for (const run of snapshot.runs) {
      lines.push(`- ${run.jobId} "${run.title}" ${run.versionLabel}: ${run.status}`);
    }
  } else {
    lines.push("No run has been started from this device yet.");
  }
  if (snapshot.savedFiles > 0) lines.push(`${snapshot.savedFiles} saved file(s) in the Library.`);
  return {
    content: limit(lines.join("\n")),
    event: {
      tone: snapshot.activeRuns > 0 ? "info" : "success",
      title: `Kaggle @${snapshot.username}`,
      detail:
        snapshot.activeRuns > 0
          ? `${snapshot.activeRuns} run${snapshot.activeRuns === 1 ? "" : "s"} in progress`
          : snapshot.runs.length > 0
            ? `${snapshot.runs.length} tracked run${snapshot.runs.length === 1 ? "" : "s"}`
            : "Connected, no runs yet",
      href: "/kaggle",
    },
  };
}

async function createAndRun(
  runtime: KaggleToolRuntime,
  record: Record<string, unknown>,
): Promise<ToolOutcome> {
  const code = stringArg(record, "code");
  if (!code || !code.trim()) {
    return {
      content: "code is required: the whole script the notebook should run.",
      event: {
        tone: "error",
        title: "No code to run",
        detail: "The request had no notebook code.",
      },
    };
  }
  if (code.length > 200_000) {
    return {
      content: "code is longer than Kaggle accepts (200,000 characters). Split the work up.",
      event: {
        tone: "error",
        title: "Notebook too long",
        detail: "Kaggle accepts up to 200,000 characters.",
      },
    };
  }

  const snapshot = await runtime.snapshot();
  if (!snapshot.connected || !snapshot.username) {
    return {
      content:
        "Kaggle compute is not connected, so nothing was started. Ask the person to connect it in Profile → Kaggle compute, or offer the code as a draft meanwhile.",
      event: {
        tone: "warning",
        title: "Kaggle not connected",
        detail: "Nothing was started.",
        href: "/kaggle",
      },
    };
  }

  const rawTitle = stringArg(record, "title")?.trim() ?? "";
  const title =
    rawTitle.length >= 5 ? rawTitle.slice(0, 100) : `${rawTitle || "EmptyFace"} run`.slice(0, 100);
  const language = record["language"] === "r" ? "r" : "python";
  const accelerator =
    record["accelerator"] === "gpu" ? "gpu" : record["accelerator"] === "tpu" ? "tpu" : "cpu";
  const internet = booleanArg(record, "internet", true);
  const minutes = clamp(numberArg(record, "minutes") ?? 20, 1, 540);

  const slugArg = stringArg(record, "notebookSlug")?.trim();
  const slug = slugArg ? slugForTitle(slugArg) : slugForTitle(title);

  const datasets: string[] = [];
  const rawDatasets = record["datasetSources"];
  if (Array.isArray(rawDatasets)) {
    for (const item of rawDatasets) {
      if (typeof item !== "string") continue;
      const normalized = normalizeDatasetRef(item);
      if (!normalized) {
        return {
          content: `"${item}" is not a dataset reference. Use owner/dataset-slug, or a kaggle.com/datasets link.`,
          event: {
            tone: "error",
            title: "Dataset not recognised",
            detail: "Use owner/dataset-slug.",
          },
        };
      }
      if (!datasets.includes(normalized)) datasets.push(normalized);
    }
  }
  if (datasets.length > MAX_DATASET_SOURCES) {
    return {
      content: `A run can attach at most ${MAX_DATASET_SOURCES} datasets; ${datasets.length} were given.`,
      event: { tone: "error", title: "Too many datasets" },
    };
  }

  const run = await runtime.createAndRun({
    notebookRef: `${snapshot.username}/${slug}`,
    title,
    code,
    language,
    kernelType: "script",
    accelerator,
    internet,
    sessionTimeoutSeconds: minutes * 60,
    datasetSources: datasets,
  });

  const hardware = accelerator.toUpperCase();
  const lines = [
    run.duplicate ? `Reused the run already started: ${run.jobId}.` : `Started ${run.jobId}.`,
    `Notebook: "${run.title}" (${run.versionLabel}) on ${hardware}, limit ${minutes} min, internet ${internet ? "on" : "off"}.`,
  ];
  if (datasets.length > 0) lines.push(`Datasets: ${datasets.join(", ")}.`);
  lines.push(`Status now: ${run.status}. Follow it with kaggle_get_job_status.`);
  lines.push(`Notebook page: ${run.notebookUrl}`);
  return {
    content: limit(lines.join("\n")),
    event: {
      tone: "success",
      title: run.duplicate ? "Run already started" : "Starting notebook",
      detail: `"${run.title}" on ${hardware} · ${run.jobId}`,
      href: `/kaggle-job?jobId=${encodeURIComponent(run.jobId)}`,
    },
  };
}

async function jobStatus(
  runtime: KaggleToolRuntime,
  record: Record<string, unknown>,
): Promise<ToolOutcome> {
  const parsed = jobIdArg(record);
  if (!parsed.ok) {
    return { content: parsed.message, event: { tone: "error", title: "Job id missing" } };
  }
  const view = await runtime.jobStatus(parsed.value);
  const failNote = view.failureMessage ? `\nKaggle's message: ${view.failureMessage}` : "";
  const content = [
    `${view.jobId} "${view.title}" ${view.versionLabel}: ${statusLine(view.status, view.failureMessage)}.`,
    view.sessionId
      ? `Session ${view.sessionId} is cancellable.`
      : "Kaggle has given no session id for this run, so it can only be stopped on kaggle.com.",
  ].join("\n");
  const tone: AgentTone =
    view.status === "error" ? "error" : view.status === "complete" ? "success" : "info";
  return {
    content: limit(`${content}${failNote}`),
    event: {
      tone,
      title: `${statusLabel(view.status).label} · ${view.versionLabel}`,
      detail: view.failureMessage ?? view.jobId,
      href: `/kaggle-job?jobId=${encodeURIComponent(view.jobId)}`,
    },
  };
}

async function jobLogs(
  runtime: KaggleToolRuntime,
  record: Record<string, unknown>,
): Promise<ToolOutcome> {
  const parsed = jobIdArg(record);
  if (!parsed.ok) {
    return { content: parsed.message, event: { tone: "error", title: "Job id missing" } };
  }
  const requested = numberArg(record, "tailLines");
  const lines = requested === null ? 80 : clamp(requested, 10, MAX_LOG_LINES);
  const view = await runtime.jobLogs(parsed.value);
  if (!view.log.trim()) {
    return {
      content: `No log lines yet for ${view.jobId} (status ${view.status}). A queued run has not started printing.`,
      event: {
        tone: view.status === "error" ? "error" : "warning",
        title: "No logs yet",
        detail: `${view.jobId} · ${statusLabel(view.status).label}`,
        href: `/kaggle-job?jobId=${encodeURIComponent(view.jobId)}`,
      },
    };
  }
  const tail = tailLines(view.log, lines);
  const header = `${view.jobId} (${view.status})${view.failureMessage ? `: ${view.failureMessage}` : ""}`;
  return {
    content: limit(
      `${header}\nLast ${tail.text.split("\n").length} log lines${tail.truncated ? " (trimmed)" : ""}:\n${tail.text}`,
    ),
    event: {
      tone: view.status === "error" ? "error" : "info",
      title: "Logs read",
      detail: `${tail.text.split("\n").length} lines${tail.truncated ? " (newest part)" : ""} · ${statusLabel(view.status).label}`,
      href: `/kaggle-job?jobId=${encodeURIComponent(view.jobId)}`,
    },
  };
}

async function listAndDownload(
  runtime: KaggleToolRuntime,
  record: Record<string, unknown>,
): Promise<ToolOutcome> {
  const parsed = jobIdArg(record);
  if (!parsed.ok) {
    return { content: parsed.message, event: { tone: "error", title: "Job id missing" } };
  }
  const save = booleanArg(record, "save", true);
  const view = await runtime.saveOutputs(parsed.value, save);
  if (view.files.length === 0) {
    return {
      content: `Kaggle lists no output files for ${view.jobId} yet. A run that is still going writes them when it finishes.`,
      event: {
        tone: "warning",
        title: "No output files",
        detail: view.jobId,
        href: `/kaggle-job?jobId=${encodeURIComponent(view.jobId)}`,
      },
    };
  }
  const list = view.files.map((file) => `- ${file.name} (${sizeLabel(file.bytes)})`).join("\n");
  const summary = save
    ? `Saved ${view.saved} of ${view.files.length} file(s) to the Library${view.skipped.length > 0 ? `; skipped: ${view.skipped.join("; ")}` : ""}.`
    : `Listed ${view.files.length} file(s); nothing was downloaded.`;
  return {
    content: limit(`${summary}\n${list}`),
    event: {
      tone: view.skipped.length > 0 ? "warning" : "success",
      title: save
        ? `Saved ${view.saved} file${view.saved === 1 ? "" : "s"} to Library`
        : "Outputs listed",
      detail: view.files
        .map((file) => file.name)
        .join(", ")
        .slice(0, 120),
      href: "/library",
    },
  };
}

/**
 * Starts a curated preset. The notebook, its parameters and its stage lines all come from the registry and the
 * task modules, so the agent cannot invent a model or a parameter the run form does not offer.
 */
/** `2 images` or `5s`, whichever the manifest holds. */
function describeTaskParams(params: TaskParams): string {
  return "count" in params ? `${params.count} image(s)` : `${params.seconds}s`;
}

async function runPreset(
  runtime: KaggleToolRuntime,
  record: Record<string, unknown>,
): Promise<ToolOutcome> {
  const presetId = stringArg(record, "preset")?.trim() ?? "";
  const preset = findModel(presetId);
  if (!preset) {
    return {
      content: `"${presetId}" is not a preset this build can run. Available: ${MODEL_PRESETS.map(
        (item) => item.id,
      ).join(", ")}.`,
      event: { tone: "error", title: "Unknown preset", detail: presetId || "none given" },
    };
  }

  const prompt = stringArg(record, "prompt")?.trim() ?? "";
  if (!prompt) {
    return {
      content: "prompt is required: say what the image or video should show.",
      event: { tone: "error", title: "No prompt", detail: "The preset needs a description." },
    };
  }

  const manifest = buildManifest({
    task: preset.taskType,
    preset: preset.id,
    repository: preset.repository,
    prompt,
    params:
      preset.taskType === "image"
        ? imageParams(numberArg(record, "count") ?? 1, record["aspect"])
        : videoParams(numberArg(record, "seconds") ?? 5, record["aspect"]),
  });
  if (!manifest) {
    return {
      content: "That request could not be turned into a run: the prompt or preset was unreadable.",
      event: { tone: "error", title: "Nothing to run" },
    };
  }

  const snapshot = await runtime.snapshot();
  if (!snapshot.connected || !snapshot.username) {
    return {
      content:
        "Kaggle compute is not connected, so nothing was started. Ask the person to connect it in Profile → Kaggle compute.",
      event: {
        tone: "warning",
        title: "Kaggle not connected",
        detail: "Nothing was started.",
        href: "/kaggle",
      },
    };
  }

  const defaultMinutes = preset.taskType === "image" ? 30 : 60;
  const minutes = clamp(numberArg(record, "minutes") ?? defaultMinutes, 1, 540);
  const title = `${preset.label} · ${prompt}`.slice(0, 100);
  const task: TaskRef = { kind: preset.taskType, preset: preset.id, prompt };

  const created = await runtime.createAndRun({
    notebookRef: `${snapshot.username}/${slugForTitle(`${preset.id}-${Date.now().toString(36)}`.slice(0, 60))}`,
    title,
    code: presetNotebook(manifest),
    language: "python",
    kernelType: "script",
    accelerator: preset.accelerator,
    internet: true,
    sessionTimeoutSeconds: minutes * 60,
    datasetSources: [],
    task,
  });

  const status = statusLabel(created.status).label.toLowerCase();
  return {
    content: [
      `Started ${preset.label} (${preset.taskType}) on Kaggle as ${created.jobId}; it is ${status}.`,
      `The preset is ${preset.status}: no run of it has been checked end to end from this app yet, so treat the`,
      "output as a first attempt and read the log if it fails.",
      "Follow it with kaggle_get_job_status, then kaggle_get_job_logs; do not paste the log into the chat.",
    ].join(" "),
    event: {
      tone: created.duplicate ? "warning" : "success",
      title: created.duplicate ? `${preset.label} was already running` : `${preset.label} started`,
      detail: `${preset.taskType} · ${describeTaskParams(manifest.params)} · ${status}`,
      href: `/kaggle-job?jobId=${encodeURIComponent(created.jobId)}`,
    },
  };
}

async function cancelJob(
  runtime: KaggleToolRuntime,
  record: Record<string, unknown>,
): Promise<ToolOutcome> {
  const parsed = jobIdArg(record);
  if (!parsed.ok) {
    return { content: parsed.message, event: { tone: "error", title: "Job id missing" } };
  }
  const view = await runtime.cancel(parsed.value);
  if (!view.sessionId) {
    return {
      content: [
        `Kaggle's API does not expose a stop for ${view.jobId}: it can only cancel a session by its numeric id,`,
        `and this run has none. The person can stop it from the notebook page: ${view.notebookUrl}`,
      ].join(" "),
      event: {
        tone: "warning",
        title: "Kaggle cannot stop this run",
        detail: "Stop it from the notebook page on kaggle.com.",
        href: `/kaggle-job?jobId=${encodeURIComponent(view.jobId)}`,
      },
    };
  }
  return {
    content: `${view.cancelled ? "Stop requested" : "Kaggle refused the stop"} for ${view.jobId}. Status: ${view.status}. ${view.message}`,
    event: {
      tone: view.cancelled ? "success" : "warning",
      title: view.cancelled ? "Stop requested" : "Kaggle refused the stop",
      detail: `${view.jobId} · ${statusLabel(view.status).label}`,
      href: `/kaggle-job?jobId=${encodeURIComponent(view.jobId)}`,
    },
  };
}

/**
 * Runs one command. Unknown names, unreadable arguments, and failures inside the app all come back as text the
 * model can act on instead of throwing, so a bad call never ends the conversation.
 */
export async function runKaggleTool(
  name: string,
  rawArguments: string,
  runtime: KaggleToolRuntime,
): Promise<ToolOutcome> {
  const args = argsOf(rawArguments);
  if (!args.ok) {
    return {
      content: `${args.message} Send a JSON object with the tool's arguments.`,
      event: { tone: "error", title: "Unreadable arguments" },
    };
  }
  try {
    switch (name) {
      case "kaggle_status":
        return await kaggleStatus(runtime);
      case "kaggle_create_and_run_notebook":
        return await createAndRun(runtime, args.value);
      case "kaggle_get_job_status":
        return await jobStatus(runtime, args.value);
      case "kaggle_get_job_logs":
        return await jobLogs(runtime, args.value);
      case "kaggle_list_and_download_outputs":
        return await listAndDownload(runtime, args.value);
      case "kaggle_cancel_job":
        return await cancelJob(runtime, args.value);
      case "kaggle_run_preset":
        return await runPreset(runtime, args.value);
      default:
        return {
          content: `There is no command called "${name}". Available commands: ${KAGGLE_TOOL_NAMES.join(", ")}.`,
          event: { tone: "warning", title: "Unknown command", detail: name },
        };
    }
  } catch (error) {
    const raw = error instanceof Error ? error.message : "The command could not be completed.";
    const message = redactSecrets(raw);
    return {
      content: `That failed: ${message}`,
      event: { tone: "error", title: "Kaggle command failed", detail: message.slice(0, 160) },
    };
  }
}
