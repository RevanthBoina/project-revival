// What the Compute screen and the composer's queue strip read: which runs are moving and which have finished.
// Kaggle exposes no session or remaining-quota list, so nothing here is estimated: a number is shown only when
// a stored run backs it.
import { isActiveStatus, type KaggleJob } from "./kaggle";

export interface ComputeSummary {
  /** Queued, running or being cancelled, newest submission first. */
  active: KaggleJob[];
  /** Finished runs, most recently finished first. */
  recent: KaggleJob[];
}

const DEFAULT_RECENT = 10;

/** Newest first; a run Kaggle has finished counts as recent even if its log has not been fetched yet. */
export function summarizeCompute(jobs: KaggleJob[], recentLimit = DEFAULT_RECENT): ComputeSummary {
  const active = jobs
    .filter((job) => isActiveStatus(job.status))
    .sort((a, b) => b.submittedAt - a.submittedAt);
  const recent = jobs
    .filter((job) => !isActiveStatus(job.status))
    .sort((a, b) => (b.completedAt ?? b.submittedAt) - (a.completedAt ?? a.submittedAt))
    .slice(0, recentLimit);
  return { active, recent };
}

/** The queue strip's line: null while nothing is moving, so the strip hides itself. */
export function queueLine(active: KaggleJob[]): string | null {
  if (active.length === 0) return null;
  const running = active.filter((job) => job.status === "running").length;
  const waiting = active.length - running;
  if (running > 0 && waiting > 0) return `${running} running · ${waiting} queued`;
  if (running > 0) return running === 1 ? "1 run in progress" : `${running} runs in progress`;
  return waiting === 1 ? "1 run queued" : `${waiting} runs queued`;
}
