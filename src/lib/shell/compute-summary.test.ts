import { describe, expect, it } from "vitest";

import { queueLine, summarizeCompute } from "../../../expo/lib/compute-summary";
import type { KaggleJob, KaggleJobStatus } from "../../../expo/lib/kaggle";

const job = (
  jobId: string,
  status: KaggleJobStatus,
  submittedAt: number,
  completedAt: number | null = null,
): KaggleJob => ({
  jobId,
  username: "someone",
  notebookRef: "someone/run",
  notebookUrl: "https://www.kaggle.com/code/someone/run",
  title: jobId,
  versionLabel: "v1",
  versionNumber: 1,
  status,
  failureMessage: null,
  submittedAt,
  completedAt,
  sessionId: null,
  lastCheckedAt: submittedAt,
});

describe("what Compute shows", () => {
  it("splits moving runs from finished ones, newest first", () => {
    const jobs = [
      job("done-old", "complete", 1, 10),
      job("running", "running", 5),
      job("queued", "queued", 7),
      job("done-new", "error", 2, 20),
    ];
    const { active, recent } = summarizeCompute(jobs);
    expect(active.map((item) => item.jobId)).toEqual(["queued", "running"]);
    expect(recent.map((item) => item.jobId)).toEqual(["done-new", "done-old"]);
  });

  it("keeps a run that is being cancelled in the moving list", () => {
    const { active } = summarizeCompute([job("stopping", "cancelRequested", 3)]);
    expect(active).toHaveLength(1);
  });

  it("caps the finished list", () => {
    const jobs = Array.from({ length: 15 }, (_, index) =>
      job(`done-${index}`, "complete", index, index + 1),
    );
    expect(summarizeCompute(jobs, 5).recent).toHaveLength(5);
    expect(summarizeCompute(jobs, 5).recent[0]?.jobId).toBe("done-14");
  });
});

describe("the queue line", () => {
  it("is null when nothing is moving", () => {
    expect(queueLine([])).toBeNull();
  });

  it("counts running and queued apart", () => {
    expect(queueLine([job("a", "running", 1), job("b", "queued", 2)])).toBe("1 running · 1 queued");
    expect(queueLine([job("a", "running", 1)])).toBe("1 run in progress");
    expect(queueLine([job("a", "queued", 1), job("b", "queued", 2)])).toBe("2 runs queued");
  });
});
