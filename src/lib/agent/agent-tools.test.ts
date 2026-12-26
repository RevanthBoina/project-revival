import { describe, expect, it } from "vitest";

import {
  KAGGLE_TOOL_NAMES,
  KAGGLE_TOOL_SPECS,
  runKaggleTool,
  type CancelView,
  type CreateNotebookRequest,
  type JobLogsView,
  type JobStatusView,
  type KaggleToolRuntime,
  type SavedOutputsView,
} from "../../../expo/lib/agent/tools";
import type { KaggleAgentSnapshot } from "../../../expo/lib/agent/prompt";

const KEY = "KGAT_neverShowThisKeyInACard0123456789";

const CONNECTED: KaggleAgentSnapshot = {
  connected: true,
  username: "gpucalc",
  runs: [
    {
      jobId: "gpucalc/house-prices#v3",
      title: "House prices",
      status: "running",
      versionLabel: "v3",
      submittedAt: Date.now() - 60_000,
    },
  ],
  activeRuns: 1,
  savedFiles: 2,
};

interface Recorder {
  created: CreateNotebookRequest[];
  status: string[];
  logs: string[];
  outputs: Array<{ jobId: string; save: boolean }>;
  cancelled: string[];
}

function fakeRuntime(
  options: {
    snapshot?: KaggleAgentSnapshot;
    jobStatus?: JobStatusView;
    jobLogs?: JobLogsView;
    outputs?: SavedOutputsView;
    cancel?: CancelView;
    throws?: Error;
  } = {},
): { runtime: KaggleToolRuntime; seen: Recorder } {
  const seen: Recorder = { created: [], status: [], logs: [], outputs: [], cancelled: [] };
  const fail = () => {
    if (options.throws) throw options.throws;
  };
  const runtime: KaggleToolRuntime = {
    async snapshot() {
      fail();
      return options.snapshot ?? CONNECTED;
    },
    async createAndRun(request) {
      fail();
      seen.created.push(request);
      return {
        jobId: `${request.notebookRef}#v4`,
        title: request.title,
        status: "queued",
        versionLabel: "v4",
        notebookUrl: `https://www.kaggle.com/code/${request.notebookRef}`,
        duplicate: false,
      };
    },
    async jobStatus(jobId) {
      fail();
      seen.status.push(jobId);
      return (
        options.jobStatus ?? {
          jobId,
          title: "House prices",
          status: "running",
          versionLabel: "v3",
          failureMessage: null,
          sessionId: 991,
          checkedAt: Date.now(),
          notebookUrl: "https://www.kaggle.com/code/gpucalc/house-prices",
        }
      );
    },
    async jobLogs(jobId) {
      fail();
      seen.logs.push(jobId);
      return (
        options.jobLogs ?? {
          jobId,
          status: "running",
          log: "epoch 1 loss=0.5\nepoch 2 loss=0.3",
          truncated: false,
          failureMessage: null,
        }
      );
    },
    async saveOutputs(jobId, save) {
      fail();
      seen.outputs.push({ jobId, save });
      return (
        options.outputs ?? {
          jobId,
          files: [
            { name: "metrics.csv", bytes: 2048 },
            { name: "plot.png", bytes: 4096 },
          ],
          saved: 2,
          skipped: [],
        }
      );
    },
    async cancel(jobId) {
      fail();
      seen.cancelled.push(jobId);
      return (
        options.cancel ?? {
          jobId,
          cancelled: true,
          status: "cancelRequested",
          message: "Kaggle accepted the stop request.",
          sessionId: 991,
          notebookUrl: "https://www.kaggle.com/code/gpucalc/house-prices",
        }
      );
    },
  };
  return { runtime, seen };
}

function spec(name: string) {
  const found = KAGGLE_TOOL_SPECS.find((tool) => tool.function.name === name);
  if (!found) throw new Error(`missing spec ${name}`);
  return found;
}

describe("Kaggle tool declarations", () => {
  it("declares exactly the commands the loop can dispatch", () => {
    expect(KAGGLE_TOOL_SPECS.map((tool) => tool.function.name)).toEqual([...KAGGLE_TOOL_NAMES]);
    expect(KAGGLE_TOOL_SPECS.every((tool) => tool.type === "function")).toBe(true);
    expect(new Set(KAGGLE_TOOL_NAMES).size).toBe(KAGGLE_TOOL_SPECS.length);
  });

  it("describes the notebook command with the settings Kaggle accepts", () => {
    const parameters = spec("kaggle_create_and_run_notebook").function.parameters as {
      required: string[];
      properties: Record<string, { enum?: string[]; type?: string; maximum?: number }>;
    };

    expect(parameters.required).toEqual(["code"]);
    expect(Object.keys(parameters.properties)).toEqual(
      expect.arrayContaining([
        "title",
        "code",
        "language",
        "accelerator",
        "internet",
        "minutes",
        "notebookSlug",
        "datasetSources",
      ]),
    );
    expect(parameters.properties["language"]?.enum).toEqual(["python", "r"]);
    expect(parameters.properties["accelerator"]?.enum).toEqual(["cpu", "gpu", "tpu"]);
    expect(parameters.properties["minutes"]?.maximum).toBe(540);
  });

  it("asks for a job id on every command that needs one", () => {
    for (const name of [
      "kaggle_get_job_status",
      "kaggle_get_job_logs",
      "kaggle_list_and_download_outputs",
      "kaggle_cancel_job",
    ]) {
      const parameters = spec(name).function.parameters as { required?: string[] };
      expect(parameters.required).toEqual(["jobId"]);
    }
  });
});

describe("kaggle_status", () => {
  it("reports the account and its runs without touching the network", async () => {
    const { runtime, seen } = fakeRuntime();

    const outcome = await runKaggleTool("kaggle_status", "{}", runtime);

    expect(outcome.content).toContain("@gpucalc");
    expect(outcome.content).toContain("gpucalc/house-prices#v3");
    expect(outcome.event.href).toBe("/kaggle");
    expect(seen.created).toHaveLength(0);
  });

  it("sends the person to connect when Kaggle is not set up", async () => {
    const { runtime } = fakeRuntime({
      snapshot: { connected: false, username: null, runs: [], activeRuns: 0, savedFiles: 0 },
    });

    const outcome = await runKaggleTool("kaggle_status", "{}", runtime);

    expect(outcome.event.tone).toBe("warning");
    expect(outcome.event.href).toBe("/kaggle");
    expect(outcome.content).toContain("not connected");
  });
});

describe("kaggle_create_and_run_notebook", () => {
  it("builds the run from the model's arguments", async () => {
    const { runtime, seen } = fakeRuntime();

    const outcome = await runKaggleTool(
      "kaggle_create_and_run_notebook",
      JSON.stringify({
        title: "House Prices Study",
        code: "print('hello')",
        language: "python",
        accelerator: "gpu",
        internet: false,
        minutes: 30,
        datasetSources: ["Zynicide/Wine-Reviews", "not a dataset"],
      }),
      runtime,
    );

    // The bad dataset is refused rather than silently dropped.
    expect(seen.created).toHaveLength(0);
    expect(outcome.event.tone).toBe("error");
    expect(outcome.content).toContain("not a dataset");

    const good = await runKaggleTool(
      "kaggle_create_and_run_notebook",
      JSON.stringify({
        title: "House Prices Study",
        code: "print('hello')",
        language: "python",
        accelerator: "gpu",
        internet: false,
        minutes: 30,
        datasetSources: ["Zynicide/Wine-Reviews"],
      }),
      runtime,
    );

    expect(seen.created).toHaveLength(1);
    const request = seen.created[0];
    expect(request?.notebookRef).toBe("gpucalc/house-prices-study");
    expect(request?.title).toBe("House Prices Study");
    expect(request?.accelerator).toBe("gpu");
    expect(request?.internet).toBe(false);
    expect(request?.sessionTimeoutSeconds).toBe(1800);
    expect(request?.datasetSources).toEqual(["zynicide/wine-reviews"]);
    expect(request?.kernelType).toBe("script");
    expect(good.content).toContain("gpucalc/house-prices-study#v4");
    expect(good.event.href).toBe("/kaggle-job?jobId=gpucalc%2Fhouse-prices-study%23v4");
    expect(good.event.tone).toBe("success");
    expect(good.event.detail).toContain("GPU");
  });

  it("falls back to a title and slug Kaggle accepts", async () => {
    const { runtime, seen } = fakeRuntime();

    await runKaggleTool(
      "kaggle_create_and_run_notebook",
      JSON.stringify({ code: "print(1)" }),
      runtime,
    );

    expect(seen.created[0]?.title).toBe("EmptyFace run");
    expect(seen.created[0]?.notebookRef).toBe("gpucalc/emptyface-run");
    expect(seen.created[0]?.accelerator).toBe("cpu");
    expect(seen.created[0]?.sessionTimeoutSeconds).toBe(1200);
  });

  it("refuses to start anything without code, or with code Kaggle cannot take", async () => {
    const { runtime, seen } = fakeRuntime();

    const missing = await runKaggleTool("kaggle_create_and_run_notebook", "{}", runtime);
    expect(missing.event.tone).toBe("error");
    expect(missing.content).toContain("code is required");

    const tooLong = await runKaggleTool(
      "kaggle_create_and_run_notebook",
      JSON.stringify({ code: "x".repeat(200_001) }),
      runtime,
    );
    expect(tooLong.event.tone).toBe("error");
    expect(tooLong.content).toContain("200,000");
    expect(seen.created).toHaveLength(0);
  });

  it("starts nothing while Kaggle is disconnected", async () => {
    const { runtime, seen } = fakeRuntime({
      snapshot: { connected: false, username: null, runs: [], activeRuns: 0, savedFiles: 0 },
    });

    const outcome = await runKaggleTool(
      "kaggle_create_and_run_notebook",
      JSON.stringify({ code: "print(1)" }),
      runtime,
    );

    expect(seen.created).toHaveLength(0);
    expect(outcome.event.tone).toBe("warning");
    expect(outcome.content).toContain("not connected");
  });
});

describe("kaggle_get_job_status", () => {
  it("reports the status and links to the run", async () => {
    const { runtime, seen } = fakeRuntime();

    const outcome = await runKaggleTool(
      "kaggle_get_job_status",
      JSON.stringify({ jobId: "gpucalc/house-prices#v3" }),
      runtime,
    );

    expect(seen.status).toEqual(["gpucalc/house-prices#v3"]);
    expect(outcome.content).toContain("Running");
    expect(outcome.event.href).toContain("/kaggle-job?jobId=");
  });

  it("surfaces Kaggle's own failure message", async () => {
    const { runtime } = fakeRuntime({
      jobStatus: {
        jobId: "gpucalc/house-prices#v3",
        title: "House prices",
        status: "error",
        versionLabel: "v3",
        failureMessage: "Session failed: out of GPU quota",
        sessionId: null,
        checkedAt: Date.now(),
        notebookUrl: "https://www.kaggle.com/code/gpucalc/house-prices",
      },
    });

    const outcome = await runKaggleTool(
      "kaggle_get_job_status",
      JSON.stringify({ jobId: "gpucalc/house-prices#v3" }),
      runtime,
    );

    expect(outcome.event.tone).toBe("error");
    expect(outcome.content).toContain("out of GPU quota");
  });

  it("refuses an id it cannot use instead of guessing", async () => {
    const { runtime, seen } = fakeRuntime();

    const outcome = await runKaggleTool(
      "kaggle_get_job_status",
      JSON.stringify({ jobId: "42" }),
      runtime,
    );

    expect(seen.status).toHaveLength(0);
    expect(outcome.event.tone).toBe("error");
    expect(outcome.content).toContain("owner/notebook#vN");
  });
});

describe("kaggle_get_job_logs", () => {
  it("returns the newest log lines and trims the rest", async () => {
    const lines = Array.from({ length: 12 }, (_, index) => `epoch ${index + 1} loss=0.${index}`);
    const { runtime, seen } = fakeRuntime({
      jobLogs: {
        jobId: "gpucalc/house-prices#v3",
        status: "running",
        log: lines.join("\n"),
        truncated: false,
        failureMessage: null,
      },
    });

    const outcome = await runKaggleTool(
      "kaggle_get_job_logs",
      JSON.stringify({ jobId: "gpucalc/house-prices#v3", tailLines: 10 }),
      runtime,
    );

    expect(seen.logs).toEqual(["gpucalc/house-prices#v3"]);
    expect(outcome.content).toContain("epoch 12 loss=0.11");
    expect(outcome.content).not.toContain("epoch 1 loss");
    expect(outcome.event.title).toBe("Logs read");
  });

  it("explains an empty log rather than pretending there is one", async () => {
    const { runtime } = fakeRuntime({
      jobLogs: {
        jobId: "gpucalc/house-prices#v3",
        status: "queued",
        log: "",
        truncated: false,
        failureMessage: null,
      },
    });

    const outcome = await runKaggleTool(
      "kaggle_get_job_logs",
      JSON.stringify({ jobId: "gpucalc/house-prices#v3" }),
      runtime,
    );

    expect(outcome.event.tone).toBe("warning");
    expect(outcome.content).toContain("No log lines yet");
  });
});

describe("kaggle_list_and_download_outputs", () => {
  it("saves every listed file and says how many reached the Library", async () => {
    const { runtime, seen } = fakeRuntime();

    const outcome = await runKaggleTool(
      "kaggle_list_and_download_outputs",
      JSON.stringify({ jobId: "gpucalc/house-prices#v3" }),
      runtime,
    );

    expect(seen.outputs).toEqual([{ jobId: "gpucalc/house-prices#v3", save: true }]);
    expect(outcome.event.tone).toBe("success");
    expect(outcome.event.title).toBe("Saved 2 files to Library");
    expect(outcome.event.href).toBe("/library");
    expect(outcome.content).toContain("metrics.csv");
    expect(outcome.content).toContain("2.0 KB");
  });

  it("can list without downloading", async () => {
    const { runtime, seen } = fakeRuntime({
      outputs: {
        jobId: "gpucalc/house-prices#v3",
        files: [{ name: "metrics.csv", bytes: 0 }],
        saved: 0,
        skipped: [],
      },
    });

    const outcome = await runKaggleTool(
      "kaggle_list_and_download_outputs",
      JSON.stringify({ jobId: "gpucalc/house-prices#v3", save: false }),
      runtime,
    );

    expect(seen.outputs[0]?.save).toBe(false);
    expect(outcome.event.title).toBe("Outputs listed");
  });

  it("says so when a file could not be kept", async () => {
    const { runtime } = fakeRuntime({
      outputs: {
        jobId: "gpucalc/house-prices#v3",
        files: [{ name: "metrics.csv", bytes: 2048 }],
        saved: 0,
        skipped: ["metrics.csv: download interrupted"],
      },
    });

    const outcome = await runKaggleTool(
      "kaggle_list_and_download_outputs",
      JSON.stringify({ jobId: "gpucalc/house-prices#v3" }),
      runtime,
    );

    expect(outcome.event.tone).toBe("warning");
    expect(outcome.content).toContain("download interrupted");
  });
});

describe("kaggle_cancel_job", () => {
  it("asks Kaggle to stop a run that has a session id", async () => {
    const { runtime, seen } = fakeRuntime();

    const outcome = await runKaggleTool(
      "kaggle_cancel_job",
      JSON.stringify({ jobId: "gpucalc/house-prices#v3" }),
      runtime,
    );

    expect(seen.cancelled).toEqual(["gpucalc/house-prices#v3"]);
    expect(outcome.event.tone).toBe("success");
    expect(outcome.content).toContain("Stop requested");
  });

  it("explains when Kaggle exposes nothing to stop", async () => {
    const { runtime } = fakeRuntime({
      cancel: {
        jobId: "gpucalc/house-prices#v3",
        cancelled: false,
        status: "running",
        message: "Kaggle did not expose a session id for this run.",
        sessionId: null,
        notebookUrl: "https://www.kaggle.com/code/gpucalc/house-prices",
      },
    });

    const outcome = await runKaggleTool(
      "kaggle_cancel_job",
      JSON.stringify({ jobId: "gpucalc/house-prices#v3" }),
      runtime,
    );

    expect(outcome.event.tone).toBe("warning");
    expect(outcome.content).toContain("does not expose a stop");
    expect(outcome.content).toContain("https://www.kaggle.com/code/gpucalc/house-prices");
  });
});

describe("tool failures stay inside the conversation", () => {
  it("answers an unknown command with the list of real ones", async () => {
    const { runtime } = fakeRuntime();

    const outcome = await runKaggleTool("kaggle_delete_everything", "{}", runtime);

    expect(outcome.event.tone).toBe("warning");
    for (const name of KAGGLE_TOOL_NAMES) expect(outcome.content).toContain(name);
  });

  it("reports unreadable arguments without throwing", async () => {
    const { runtime } = fakeRuntime();

    const outcome = await runKaggleTool("kaggle_status", "{not json", runtime);

    expect(outcome.event.tone).toBe("error");
    expect(outcome.content).toContain("not valid JSON");
  });

  it("turns a failed call into text the model can react to", async () => {
    const { runtime } = fakeRuntime({ throws: new Error("Kaggle is rate limiting requests.") });

    const outcome = await runKaggleTool("kaggle_status", "{}", runtime);

    expect(outcome.event.tone).toBe("error");
    expect(outcome.content).toContain("Kaggle is rate limiting requests.");
  });

  it("never puts a credential in a card or a reply, even when a runtime error names one", async () => {
    const { runtime } = fakeRuntime({ throws: new Error(`bad token ${KEY}`) });

    const outcomes = await Promise.all(
      KAGGLE_TOOL_NAMES.map((name) =>
        runKaggleTool(
          name,
          JSON.stringify({ jobId: "gpucalc/house-prices#v3", code: "print(1)" }),
          runtime,
        ),
      ),
    );

    for (const outcome of outcomes) {
      expect(outcome.content).not.toContain(KEY);
      expect(JSON.stringify(outcome.event)).not.toContain(KEY);
    }
  });
});

/** The manifest the notebook was generated from: base64 in the source, decoded here. */
interface DecodedManifest {
  repository: string;
  prompt: string;
  params: { aspect?: string; count?: number; seconds?: number };
}

function manifestOf(code: string): DecodedManifest {
  const encoded = code.match(/b64decode\("([^"]+)"\)/)?.[1];
  if (!encoded) throw new Error("no manifest in the generated notebook");
  return JSON.parse(Buffer.from(encoded, "base64").toString("utf8")) as DecodedManifest;
}

describe("starting a preset", () => {
  it("builds the run from the registry, not from the model's imagination", async () => {
    const { runtime, seen } = fakeRuntime();

    const outcome = await runKaggleTool(
      "kaggle_run_preset",
      JSON.stringify({ preset: "flux.1-schnell", prompt: "a neon rooftop at night" }),
      runtime,
    );

    expect(outcome.event.tone).toBe("success");
    const created = seen.created[0];
    expect(created?.accelerator).toBe("gpu");
    expect(created?.notebookRef.startsWith("gpucalc/")).toBe(true);
    expect(created?.code).toContain("EMPTYFACE_STAGE");
    const manifest = manifestOf(created?.code ?? "");
    expect(manifest.repository).toBe("black-forest-labs/FLUX.1-schnell");
    expect(manifest.prompt).toBe("a neon rooftop at night");
    expect(manifest.params).toEqual({ aspect: "1:1", count: 1 });
    expect(created?.task).toEqual({
      kind: "image",
      preset: "flux.1-schnell",
      prompt: "a neon rooftop at night",
    });
  });

  it("keeps one accelerator and the preset's own task type for video", async () => {
    const { runtime, seen } = fakeRuntime();

    const outcome = await runKaggleTool(
      "kaggle_run_preset",
      JSON.stringify({ preset: "wan2.1-t2v-1.3b", prompt: "waves at dusk", seconds: 3 }),
      runtime,
    );

    expect(outcome.content).toContain("Wan 2.1 T2V 1.3B");
    const created = seen.created[0];
    expect(created?.accelerator).toBe("gpu");
    const manifest = manifestOf(created?.code ?? "");
    expect(manifest.repository).toBe("Wan-AI/Wan2.1-T2V-1.3B");
    expect(manifest.params).toEqual({ aspect: "16:9", seconds: 3 });
    // 3 seconds at 16 fps, plus the first frame.
    expect(created?.code).toContain("frames = 49");
    expect(created?.task?.kind).toBe("video");
  });

  it("says a preset is experimental instead of promising a result", async () => {
    const { runtime } = fakeRuntime();
    const outcome = await runKaggleTool(
      "kaggle_run_preset",
      JSON.stringify({ preset: "flux.1-schnell", prompt: "a cat" }),
      runtime,
    );
    expect(outcome.content).toContain("experimental");
    expect(outcome.content).toContain("kaggle_get_job_status");
  });

  it("refuses a preset this build does not ship, and starts nothing", async () => {
    const { runtime, seen } = fakeRuntime();
    const outcome = await runKaggleTool(
      "kaggle_run_preset",
      JSON.stringify({ preset: "sdxl", prompt: "a cat" }),
      runtime,
    );
    expect(outcome.event.tone).toBe("error");
    expect(outcome.content).toContain("flux.1-schnell");
    expect(seen.created).toEqual([]);
  });

  it("asks for a prompt rather than guessing one", async () => {
    const { runtime, seen } = fakeRuntime();
    const outcome = await runKaggleTool(
      "kaggle_run_preset",
      JSON.stringify({ preset: "flux.1-schnell", prompt: "   " }),
      runtime,
    );
    expect(outcome.event.tone).toBe("error");
    expect(seen.created).toEqual([]);
  });

  it("starts nothing while Kaggle is disconnected", async () => {
    const { runtime, seen } = fakeRuntime({
      snapshot: { connected: false, username: null, runs: [], activeRuns: 0, savedFiles: 0 },
    });
    const outcome = await runKaggleTool(
      "kaggle_run_preset",
      JSON.stringify({ preset: "flux.1-schnell", prompt: "a cat" }),
      runtime,
    );
    expect(outcome.event.tone).toBe("warning");
    expect(seen.created).toEqual([]);
  });
});
