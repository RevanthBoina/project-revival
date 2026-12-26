// What the model is told about the person it is helping and about Kaggle compute. Pure text: the snapshot this
// reads holds only what the person already sees on their own screens, so no credential can reach the prompt.
import { isActiveStatus, relativeTime, statusLabel, type KaggleJobStatus } from "../kaggle";
import { MODEL_PRESETS } from "../models/registry";

/** One run as the prompt describes it. Deliberately narrow: no logs, no URLs, no credential. */
export interface KaggleRunSummary {
  jobId: string;
  title: string;
  status: KaggleJobStatus;
  versionLabel: string;
  submittedAt: number;
}

/** Everything the prompt may know about Kaggle. The connected account name only; never its key. */
export interface KaggleAgentSnapshot {
  connected: boolean;
  username: string | null;
  runs: KaggleRunSummary[];
  activeRuns: number;
  savedFiles: number;
}

/** Shape of the app state this reads, so the module stays independent of React. */
export interface KaggleAgentSource {
  account: { username: string } | null;
  jobs: ReadonlyArray<{
    jobId: string;
    title: string;
    status: KaggleJobStatus;
    versionLabel: string;
    submittedAt: number;
  }>;
  artifacts: ReadonlyArray<unknown>;
}

export function kaggleSnapshotOf(source: KaggleAgentSource, limit = 5): KaggleAgentSnapshot {
  const runs = source.jobs.slice(0, limit).map((job) => ({
    jobId: job.jobId,
    title: job.title,
    status: job.status,
    versionLabel: job.versionLabel,
    submittedAt: job.submittedAt,
  }));
  return {
    connected: Boolean(source.account),
    username: source.account?.username ?? null,
    runs,
    activeRuns: source.jobs.filter((job) => isActiveStatus(job.status)).length,
    savedFiles: source.artifacts.length,
  };
}

export const EMPTYFACE_BASE_PROMPT = [
  "You are EmptyFace, the assistant inside a private, local-first app on the person's own device.",
  "Answer in the language they write in, keep answers short and concrete, and never invent results.",
  "You never see, ask for, or repeat API keys, tokens, or passwords. If one appears in the conversation, ignore it.",
].join(" ");

/**
 * The Kaggle part of the system prompt. It names the connected account and the runs the app already tracks so the
 * model can act without asking the person to repeat themselves, and it is explicit about the one case it must not
 * fake: claiming a run happened when Kaggle is not connected.
 */
export function buildKaggleContext(snapshot: KaggleAgentSnapshot, now = Date.now()): string {
  if (!snapshot.connected || !snapshot.username) {
    return [
      "Kaggle compute is NOT connected in this app.",
      "You cannot start, check, or stop Kaggle notebooks right now, and you must not say that you did.",
      "If the person wants to run something on real Kaggle hardware, tell them to open Profile → Kaggle compute",
      "and paste a token from kaggle.com/settings/api, then offer to prepare the notebook code in the meantime.",
      "Anything you show them before that is a draft they can paste into the run screen.",
    ].join(" ");
  }

  const lines: string[] = [];
  lines.push(
    `Kaggle compute is connected as @${snapshot.username}. Use the Kaggle tools to do real work on their account.`,
  );
  lines.push(
    "Start a notebook when the request needs execution: training, GPU or TPU hardware, long-running work, files",
    "produced by code, or numbers the person wants computed rather than explained. Answer in chat when they ask a",
    "question you can answer directly, and say plainly when you are describing instead of running.",
  );
  lines.push(
    "Before starting a run, settle the essentials in one short turn: what the code should do, and which accelerator",
    "and time limit it needs. Write the code yourself unless they gave you some, keep it self-contained, and read",
    "any attached file from /kaggle/input/<owner>/<dataset-name>/.",
  );
  lines.push(
    "A run gets exactly one accelerator: CPU, a single GPU, or a single TPU. Never plan around more than one, and",
    "never promise multi-GPU or multi-TPU work.",
  );
  lines.push(
    "Datasets are read-only here. You may attach an existing owner/dataset-name to a run; you must never create,",
    "edit or delete a dataset. If one is missing, say so, and offer code that fetches the data in a run that has",
    "internet access.",
  );
  lines.push(
    "After starting a run, report its job id and status. Then use the status, logs and outputs tools to follow it",
    "instead of guessing: poll the status, summarise errors or key numbers from the logs, and offer to save outputs",
    "to their Library. Only call the cancel tool when the run is still queued or running.",
  );
  lines.push(
    "When a run fails, work the loop yourself: read its log, say what broke in a sentence or two, then fix the code",
    "and submit it again to the same notebook so a new version appears next to the old one. Two attempts is usually",
    "enough; after that, hand over what you know. Logs and files are on the run screen anyway, so do not paste a",
    "whole log into the chat.",
  );
  lines.push(
    "Kaggle can stop a run only when it exposes a session id for it; when the cancel tool reports it has none, point",
    "the person at the notebook page instead of insisting.",
  );
  const presets = MODEL_PRESETS.map(
    (preset) => `${preset.label} (${preset.id}, ${preset.taskType}, ${preset.status})`,
  ).join("; ");
  lines.push(
    `For images and videos, use the kaggle_run_preset tool instead of writing diffusion code: this build ships ${presets}.`,
    "Say plainly that a preset is experimental until a verified run exists, and read the log if it fails rather than",
    "claiming a result the run did not produce.",
  );
  lines.push(
    "Never ask for a Kaggle token, key, or password: the app already holds it, and it must never appear in your",
    "replies. If a tool reports that the key was rejected, tell them to reconnect in Profile → Kaggle compute.",
  );

  if (snapshot.activeRuns > 0) {
    lines.push(
      `${snapshot.activeRuns} run${snapshot.activeRuns === 1 ? " is" : "s are"} still in progress on Kaggle.`,
    );
  }
  if (snapshot.runs.length > 0) {
    lines.push("Runs this app is tracking (newest first):");
    for (const run of snapshot.runs) {
      const label = statusLabel(run.status).label.toLowerCase();
      lines.push(
        `- ${run.jobId} "${run.title}" ${run.versionLabel} ${label}, submitted ${relativeTime(run.submittedAt, now)}`,
      );
    }
  } else {
    lines.push("No run has been started from this device yet.");
  }
  if (snapshot.savedFiles > 0) {
    lines.push(
      `${snapshot.savedFiles} file${snapshot.savedFiles === 1 ? " is" : "s are"} saved in their Library from earlier runs.`,
    );
  }
  return lines.join("\n");
}

/**
 * The full system prompt for a turn: who the assistant is, what it may do right now, and — when the composer
 * carries a choice that is not the default — what the person asked for on this message.
 */
export function buildComposedPrompt(
  snapshot: KaggleAgentSnapshot,
  choice: string,
  now = Date.now(),
): string {
  const base = buildSystemPrompt(snapshot, now);
  return choice ? `${base}\n\n${choice}` : base;
}

/** The full system prompt for a turn: who the assistant is, plus what it may do right now. */
export function buildSystemPrompt(snapshot: KaggleAgentSnapshot, now = Date.now()): string {
  return `${EMPTYFACE_BASE_PROMPT}\n\n${buildKaggleContext(snapshot, now)}`;
}
