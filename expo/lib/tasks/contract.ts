// What a preset task is doing, in words a person can follow. Kaggle reports a kernel state; the notebook prints
// its own stage lines; this module turns both into one small vocabulary the UI and the agent share.
import type { KaggleJobStatus } from "../kaggle";

export type TaskKind = "image" | "video";

export type TaskStage = "preparing" | "running" | "finishing" | "ready" | "stopped" | "failed";

/** The order stages arrive in; a stage never goes backwards in the UI. */
export const TASK_STAGES: readonly TaskStage[] = ["preparing", "running", "finishing", "ready"];

export const STAGE_LABELS: Record<TaskStage, string> = {
  preparing: "Preparing",
  running: "Running",
  finishing: "Finishing",
  ready: "Ready",
  stopped: "Stopped",
  failed: "Failed",
};

/** One `EMPTYFACE_STAGE` line from a notebook, already cleaned up. */
export interface TaskProgress {
  stage: TaskStage;
  /** 0–100 when the notebook measured it; null when it only knows the stage. */
  percent: number | null;
  note: string | null;
  at: number;
}

/** A task the notebook identified itself as running, kept next to the job so the screens can label it. */
export interface TaskRef {
  kind: TaskKind;
  /** The registry id the run was started from. */
  preset: string;
  prompt: string;
}

export function isTaskKind(value: unknown): value is TaskKind {
  return value === "image" || value === "video";
}

export function isTaskStage(value: unknown): value is TaskStage {
  return typeof value === "string" && value in STAGE_LABELS;
}

export function taskRef(value: unknown): TaskRef | null {
  if (!value || typeof value !== "object") return null;
  const ref = value as Partial<TaskRef>;
  if (!isTaskKind(ref.kind) || typeof ref.preset !== "string" || ref.preset.length === 0) {
    return null;
  }
  return {
    kind: ref.kind,
    preset: ref.preset,
    prompt: typeof ref.prompt === "string" ? ref.prompt.slice(0, 4000) : "",
  };
}

/**
 * The stage to show: Kaggle's own state decides when nothing finer is known, and a notebook's stage line is
 * believed only while the run is actually running.
 */
export function taskStage(status: KaggleJobStatus, reported: TaskStage | null): TaskStage {
  if (status === "complete") return "ready";
  if (status === "queued") return "preparing";
  if (status === "cancelRequested" || status === "cancelAcknowledged") return "stopped";
  if (
    status === "error" ||
    status === "newScript" ||
    status === "unknown" ||
    status === "__unknown__"
  ) {
    return "failed";
  }
  return reported ?? "running";
}

/** A one-line summary for a card or a prompt: `Running · 42%`. */
export function describeStage(stage: TaskStage, percent: number | null): string {
  const label = STAGE_LABELS[stage];
  return percent === null ? label : `${label} · ${Math.round(percent)}%`;
}
