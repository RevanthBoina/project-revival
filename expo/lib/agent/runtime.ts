// Connects the agent's commands to the app: the Kaggle client, the device key, the saved files, and the state
// the screens already use. The key is read here and handed to one request at a time; it is never returned to the
// agent, so no tool result, prompt, or card can contain it.
import {
  describeKaggleFailure,
  fetchKaggleLogs,
  fetchKaggleOutputs,
  fetchKaggleStatus,
  stopKaggleRun,
  submitKaggleRun,
} from "../kaggle-api";
import { readKaggleCredential, type KaggleCredential } from "../kaggle-credential";
import { saveArtifactFile } from "../kaggle-files";
import {
  makeArtifactId,
  makeIdempotencyKey,
  type KaggleAccount,
  type KaggleJob,
  type KaggleRunConfig,
  type SavedArtifact,
  type StatusReport,
} from "../kaggle";
import { kaggleSnapshotOf } from "./prompt";
import type {
  CancelView,
  CreateNotebookRequest,
  CreatedRun,
  JobLogsView,
  JobStatusView,
  KaggleToolRuntime,
  SavedOutputsView,
} from "./tools";

/** The slice of app state the agent needs; kept structural so this module never imports React. */
export interface KaggleAgentState {
  account: KaggleAccount | null;
  jobs: KaggleJob[];
  artifacts: SavedArtifact[];
}

export interface KaggleAgentStore {
  getKaggleState(): KaggleAgentState;
  saveJob(job: KaggleJob, run: KaggleRunConfig): void;
  updateJob(jobId: string, patch: Partial<KaggleJob>): void;
  applyStatus(jobId: string, report: StatusReport): void;
  addArtifacts(artifacts: SavedArtifact[]): void;
}

/** Files one run may save in one go; a run that writes more can be saved again from its screen. */
const MAX_FILES_PER_SAVE = 12;

function missingKey(): Error {
  return new Error(
    "The Kaggle key is not on this device. Connect it again in Profile → Kaggle compute.",
  );
}

function findJob(state: KaggleAgentState, jobId: string): KaggleJob {
  const wanted = jobId.trim().toLowerCase();
  const job = state.jobs.find((item) => item.jobId.toLowerCase() === wanted);
  if (!job) {
    throw new Error(
      `This device has no record of ${jobId}. Use kaggle_status to see the runs it is tracking.`,
    );
  }
  return job;
}

function jobFromRun(
  run: KaggleRunConfig,
  created: Awaited<ReturnType<typeof submitKaggleRun>>,
): KaggleJob {
  const now = Date.now();
  return {
    jobId: created.jobId,
    username: created.username,
    notebookRef: created.notebookRef,
    notebookUrl: created.notebookUrl,
    title: created.title,
    versionLabel: created.versionLabel,
    versionNumber: created.versionNumber,
    status: created.status,
    failureMessage: created.failureMessage,
    submittedAt: created.submittedAt,
    completedAt: created.completedAt,
    sessionId: created.sessionId,
    lastCheckedAt: now,
    outputs: undefined,
    log: undefined,
  };
}

/**
 * Builds the runtime the chat agent uses. Every call that reaches Kaggle happens here, with the same ownership
 * and idempotency rules as the screens: the backend decides what the connected account may touch.
 */
export function createKaggleAgentRuntime(store: KaggleAgentStore): KaggleToolRuntime {
  const credential = async (): Promise<KaggleCredential> => {
    const saved = await readKaggleCredential();
    if (!saved) throw missingKey();
    return saved;
  };

  /** Turns anything the backend or Kaggle threw into the message the person would read on a screen. */
  const guard = async <T>(action: () => Promise<T>): Promise<T> => {
    try {
      return await action();
    } catch (error) {
      throw new Error(describeKaggleFailure(error));
    }
  };

  return {
    async snapshot() {
      return kaggleSnapshotOf(store.getKaggleState());
    },

    async createAndRun(request: CreateNotebookRequest): Promise<CreatedRun> {
      const key = await credential();
      const run: KaggleRunConfig = {
        notebookRef: request.notebookRef,
        title: request.title,
        code: request.code,
        language: request.language,
        kernelType: request.kernelType,
        accelerator: request.accelerator,
        internet: request.internet,
        sessionTimeoutSeconds: request.sessionTimeoutSeconds,
        datasetSources: request.datasetSources,
      };
      const created = await guard(() => submitKaggleRun(key, run, makeIdempotencyKey()));
      const job = jobFromRun(run, created);
      // A preset run keeps the task it came from, so its card can name the model without asking Kaggle.
      store.saveJob(request.task ? { ...job, task: request.task } : job, run);
      return {
        jobId: created.jobId,
        title: created.title,
        status: created.status,
        versionLabel: created.versionLabel,
        notebookUrl: created.notebookUrl,
        duplicate: created.duplicate,
      };
    },

    async jobStatus(jobId: string): Promise<JobStatusView> {
      const job = findJob(store.getKaggleState(), jobId);
      const key = await credential();
      const report = await guard(() => fetchKaggleStatus(key, job));
      store.applyStatus(job.jobId, report);
      const updated = store.getKaggleState().jobs.find((item) => item.jobId === job.jobId);
      return {
        jobId: job.jobId,
        title: job.title,
        status: report.status,
        versionLabel: job.versionLabel,
        failureMessage: report.failureMessage,
        sessionId: report.sessionId ?? job.sessionId,
        checkedAt: report.checkedAt,
        notebookUrl: updated?.notebookUrl ?? job.notebookUrl,
      };
    },

    async jobLogs(jobId: string): Promise<JobLogsView> {
      const job = findJob(store.getKaggleState(), jobId);
      const key = await credential();
      const logs = await guard(() => fetchKaggleLogs(key, job));
      store.updateJob(job.jobId, { log: logs.log, logFetchedAt: logs.fetchedAt });
      return {
        jobId: job.jobId,
        status: job.status,
        log: logs.log,
        truncated: logs.truncated,
        failureMessage: job.failureMessage,
      };
    },

    async saveOutputs(jobId: string, save: boolean): Promise<SavedOutputsView> {
      const job = findJob(store.getKaggleState(), jobId);
      const key = await credential();
      // Kaggle's links expire quickly, so they are taken fresh right before they are used.
      const listing = await guard(() => fetchKaggleOutputs(key, job));
      store.updateJob(job.jobId, {
        outputs: listing.files,
        outputsFetchedAt: listing.fetchedAt,
      });

      const files = listing.files.slice(0, MAX_FILES_PER_SAVE);
      if (!save) {
        return {
          jobId: job.jobId,
          files: files.map((file) => ({ name: file.name, bytes: 0 })),
          saved: 0,
          skipped: [],
        };
      }

      const saved: SavedArtifact[] = [];
      const listed: Array<{ name: string; bytes: number }> = [];
      const skipped: string[] = [];
      for (const file of files) {
        try {
          const stored = await saveArtifactFile({
            url: file.url,
            fileName: file.name,
            folder: `${job.notebookRef}-${job.versionLabel}`,
          });
          listed.push({ name: file.name, bytes: stored.bytes });
          saved.push({
            id: makeArtifactId(job.jobId, file.name),
            jobId: job.jobId,
            notebookRef: job.notebookRef,
            versionLabel: job.versionLabel,
            name: file.name,
            uri: stored.uri,
            bytes: stored.bytes,
            savedAt: Date.now(),
          });
        } catch (error) {
          skipped.push(`${file.name}: ${error instanceof Error ? error.message : "not saved"}`);
        }
      }
      // Recorded only after the bytes are on the device, so the Library never lists a missing file.
      store.addArtifacts(saved);
      return { jobId: job.jobId, files: listed, saved: saved.length, skipped };
    },

    async cancel(jobId: string): Promise<CancelView> {
      const job = findJob(store.getKaggleState(), jobId);
      if (!job.sessionId) {
        return {
          jobId: job.jobId,
          cancelled: false,
          status: job.status,
          message: "Kaggle did not expose a session id for this run.",
          sessionId: null,
          notebookUrl: job.notebookUrl,
        };
      }
      const key = await credential();
      const result = await guard(() => stopKaggleRun(key, job));
      store.updateJob(job.jobId, { status: result.status, cancelMessage: result.message });
      return {
        jobId: job.jobId,
        cancelled: result.cancelled,
        status: result.status,
        message: result.message,
        sessionId: job.sessionId,
        notebookUrl: job.notebookUrl,
      };
    },
  };
}
