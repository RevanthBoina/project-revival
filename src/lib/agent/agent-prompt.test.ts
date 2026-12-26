import { describe, expect, it } from "vitest";

import {
  kaggleSnapshotOf,
  buildKaggleContext,
  buildComposedPrompt,
  buildSystemPrompt,
  type KaggleAgentSource,
} from "../../../expo/lib/agent/prompt";

const NOW = 1_700_000_000_000;
const KEY = "KGAT_thisMustNeverReachThePrompt0123456789";

function source(overrides: Partial<KaggleAgentSource> = {}): KaggleAgentSource {
  return {
    account: null,
    jobs: [],
    artifacts: [],
    ...overrides,
  };
}

describe("Kaggle context in the system prompt", () => {
  it("names the connected account and the runs the app tracks", () => {
    const snapshot = kaggleSnapshotOf(
      source({
        account: { username: "gpucalc" },
        jobs: [
          {
            jobId: "gpucalc/house-prices#v3",
            title: "House prices",
            status: "running",
            versionLabel: "v3",
            submittedAt: NOW - 60_000,
          },
          {
            jobId: "gpucalc/iris#v1",
            title: "Iris",
            status: "complete",
            versionLabel: "v1",
            submittedAt: NOW - 86_400_000,
          },
        ],
        artifacts: [{ id: "a" }],
      }),
    );

    const prompt = buildSystemPrompt(snapshot, NOW);

    expect(prompt).toContain("@gpucalc");
    expect(prompt).toContain("gpucalc/house-prices#v3");
    expect(prompt).toContain("gpucalc/iris#v1");
    expect(prompt).toContain("1 run is still in progress");
    expect(prompt).toContain("1 file is saved in their Library");
    expect(prompt).toContain("Use the Kaggle tools");
    expect(snapshot.activeRuns).toBe(1);
  });

  it("states the limits the person works inside: one accelerator, read-only datasets", () => {
    const prompt = buildSystemPrompt(
      kaggleSnapshotOf(source({ account: { username: "gpucalc" } })),
      NOW,
    );

    expect(prompt).toContain("exactly one accelerator");
    expect(prompt).toContain("multi-GPU");
    expect(prompt).toContain("Datasets are read-only");
    expect(prompt).toContain("never create");
    expect(prompt).toContain("edit or delete a dataset");
  });

  it("tells the model how to recover from a failed run itself", () => {
    const prompt = buildSystemPrompt(
      kaggleSnapshotOf(source({ account: { username: "gpucalc" } })),
      NOW,
    );

    expect(prompt).toContain("read its log");
    expect(prompt).toContain("submit it again to the same notebook");
    expect(prompt).toContain("do not paste a");
    expect(prompt).toContain("exposes a session id");
  });

  it("tells the model not to claim a run when Kaggle is not connected", () => {
    const prompt = buildSystemPrompt(kaggleSnapshotOf(source()), NOW);

    expect(prompt).toContain("Kaggle compute is NOT connected");
    expect(prompt).toContain("must not say that you did");
    expect(prompt).toContain("Profile → Kaggle compute");
    expect(prompt).not.toContain("Use the Kaggle tools to do real work");
  });

  it("keeps the list of runs to the newest few so the prompt stays small", () => {
    const jobs = Array.from({ length: 9 }, (_, index) => ({
      jobId: `gpucalc/notebook-${index}#v1`,
      title: `Notebook ${index}`,
      status: "complete" as const,
      versionLabel: "v1",
      submittedAt: NOW - index * 1_000,
    }));

    const snapshot = kaggleSnapshotOf(source({ account: { username: "gpucalc" }, jobs }));

    expect(snapshot.runs).toHaveLength(5);
    expect(snapshot.runs[0]?.jobId).toBe("gpucalc/notebook-0#v1");
  });

  it("never carries a credential, even when the state it reads holds one", () => {
    const leaky = {
      account: { username: "gpucalc", key: KEY, credential: { username: "gpucalc", key: KEY } },
      jobs: [],
      artifacts: [],
    } as unknown as KaggleAgentSource;

    const snapshot = kaggleSnapshotOf(leaky);
    const prompt = buildSystemPrompt(snapshot, NOW);

    expect(JSON.stringify(snapshot)).not.toContain(KEY);
    expect(prompt).not.toContain(KEY);
    expect(prompt).not.toMatch(/KGAT_/);
    expect(prompt).not.toMatch(/api[_-]?key\s*[:=]/i);
  });

  it("says nothing about runs when none exist", () => {
    const prompt = buildSystemPrompt(
      kaggleSnapshotOf(source({ account: { username: "gpucalc" } })),
      NOW,
    );

    expect(prompt).toContain("No run has been started from this device yet");
    expect(buildKaggleContext(kaggleSnapshotOf(source()), NOW)).not.toContain("No run has been");
  });
});

describe("the composer's choice in the prompt", () => {
  it("adds nothing when the defaults are in use", () => {
    const snapshot = kaggleSnapshotOf(source());
    expect(buildComposedPrompt(snapshot, "", NOW)).toBe(buildSystemPrompt(snapshot, NOW));
  });

  it("appends what the person chose, after the rest of the prompt", () => {
    const snapshot = kaggleSnapshotOf(source());
    const prompt = buildComposedPrompt(snapshot, 'They asked for the model "other".', NOW);
    expect(prompt.startsWith(buildSystemPrompt(snapshot, NOW))).toBe(true);
    expect(prompt.endsWith('They asked for the model "other".')).toBe(true);
  });
});
