import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiRouteError } from "@/lib/api-route";

import {
  forgetSubmissions,
  readRunLogs,
  readRunOutputs,
  readRunStatus,
  recallSubmission,
  requestRunCancel,
  submitRun,
} from "./kaggle-jobs.server";

const CREDENTIAL = { username: "revanth", key: "abcdef1234567890abcdef" };

interface RecordedCall {
  url: string;
  body: unknown;
}

let calls: RecordedCall[] = [];
let respond: (url: string, body: unknown) => Response;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function spec(overrides: Record<string, unknown> = {}) {
  return {
    notebook: { owner: "revanth", slug: "my-notebook" },
    title: "My EmptyFace run",
    code: "print('hello')",
    language: "python" as const,
    kernelType: "script" as const,
    accelerator: "cpu" as const,
    internet: true,
    sessionTimeoutSeconds: 1200,
    datasetSources: [],
    ...overrides,
  };
}

beforeEach(() => {
  calls = [];
  respond = () => json({ versionNumber: 1 });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request, init: RequestInit = {}) => {
      const url = String(input);
      const body = typeof init.body === "string" ? (JSON.parse(init.body) as unknown) : undefined;
      calls.push({ url, body });
      return respond(url, body);
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  forgetSubmissions("user-1");
  forgetSubmissions("user-2");
});

describe("submitting a run", () => {
  it("queues one version and describes the run it created", async () => {
    respond = (url) =>
      url.endsWith("/kernels/push")
        ? json({ ref: "revanth/my-notebook", versionNumber: 3, url: "" })
        : json({ code: 404, message: "NotFound" }, 404);

    const { job, duplicate } = await submitRun({
      userId: "user-1",
      credential: CREDENTIAL,
      idempotencyKey: "attempt-0001",
      spec: spec(),
    });

    expect(duplicate).toBe(false);
    expect(job).toMatchObject({
      jobId: "revanth/my-notebook#v3",
      notebookRef: "revanth/my-notebook",
      versionLabel: "v3",
      versionNumber: 3,
      status: "queued",
      sessionId: null,
      completedAt: null,
      notebookUrl: "https://www.kaggle.com/code/revanth/my-notebook",
    });
    expect(calls.map((call) => call.url)).toEqual([
      "https://www.kaggle.com/api/v1/kernels/status?userName=revanth&kernelSlug=my-notebook",
      "https://www.kaggle.com/api/v1/kernels/push",
    ]);
  });

  it("still queues the run when Kaggle refuses to report the notebook's state", async () => {
    // A refusal while reading the current state is not a reason to lose the submission.
    respond = (url) =>
      url.endsWith("/kernels/push")
        ? json({ ref: "revanth/my-notebook", versionNumber: 2 })
        : new Response("", { status: 403 });

    const { job } = await submitRun({
      userId: "user-1",
      credential: CREDENTIAL,
      idempotencyKey: "attempt-refused",
      spec: spec(),
    });

    expect(job.jobId).toBe("revanth/my-notebook#v2");
    expect(calls.filter((call) => call.url.endsWith("/kernels/push"))).toHaveLength(1);
  });

  it("tracks the ref Kaggle says it created", async () => {
    // Kaggle may normalise the slug; the run is the notebook it names, not the one that was asked for.
    respond = (url) =>
      url.endsWith("/kernels/push")
        ? json({ ref: "revanth/my-notebook-2", versionNumber: 4, url: "" })
        : json({ code: 404, message: "NotFound" }, 404);

    const { job } = await submitRun({
      userId: "user-1",
      credential: CREDENTIAL,
      idempotencyKey: "attempt-renamed",
      spec: spec(),
    });

    expect(job.notebookRef).toBe("revanth/my-notebook-2");
    expect(job.jobId).toBe("revanth/my-notebook-2#v4");
  });

  it("refuses to track a run Kaggle created under another account", async () => {
    respond = (url) =>
      url.endsWith("/kernels/push")
        ? json({ ref: "revanthboina/helllo", versionNumber: 1, url: "" })
        : json({ code: 404, message: "NotFound" }, 404);

    const failure = await submitRun({
      userId: "user-1",
      credential: { username: "revanthboina019", key: "abcdef1234567890abcdef" },
      idempotencyKey: "attempt-other-account",
      spec: spec({ notebook: { owner: "revanthboina019", slug: "my-notebook" } }),
    }).catch((error: unknown) => error);

    expect((failure as ApiRouteError).status).toBe(409);
    expect((failure as ApiRouteError).message).toContain("revanthboina");
  });

  it("does not push anything when the key itself is refused", async () => {
    respond = () => json({ code: 401, message: "Unauthorized" }, 401);

    await expect(
      submitRun({
        userId: "user-1",
        credential: CREDENTIAL,
        idempotencyKey: "attempt-badkey",
        spec: spec(),
      }),
    ).rejects.toMatchObject({ status: 422 });
    expect(calls.filter((call) => call.url.endsWith("/kernels/push"))).toHaveLength(0);
  });

  it("answers a retry with the run it already queued, without pushing again", async () => {
    respond = (url) =>
      url.includes("GetKernelSessionStatus")
        ? json({ code: 404, message: "NotFound" }, 404)
        : json({ versionNumber: 5 });

    const first = await submitRun({
      userId: "user-1",
      credential: CREDENTIAL,
      idempotencyKey: "attempt-retry",
      spec: spec(),
    });
    const second = await submitRun({
      userId: "user-1",
      credential: CREDENTIAL,
      idempotencyKey: "attempt-retry",
      spec: spec(),
    });

    expect(second.duplicate).toBe(true);
    expect(second.job.jobId).toBe(first.job.jobId);
    expect(calls.filter((call) => call.url.endsWith("/kernels/push"))).toHaveLength(1);
    expect(recallSubmission("user-1", "attempt-retry")?.jobId).toBe(first.job.jobId);
  });

  it("refuses a second run while the notebook already has one queued", async () => {
    respond = () => json({ status: "QUEUED" });

    const failure = await submitRun({
      userId: "user-1",
      credential: CREDENTIAL,
      idempotencyKey: "attempt-busy",
      spec: spec(),
    }).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(ApiRouteError);
    expect((failure as ApiRouteError).status).toBe(409);
    expect(calls.some((call) => call.url.endsWith("/kernels/push"))).toBe(false);
  });

  it("refuses a notebook another Kaggle account owns", async () => {
    const failure = await submitRun({
      userId: "user-1",
      credential: CREDENTIAL,
      idempotencyKey: "attempt-foreign",
      spec: spec({ notebook: { owner: "someone-else", slug: "their-notebook" } }),
    }).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(ApiRouteError);
    expect((failure as ApiRouteError).status).toBe(403);
    expect(calls).toHaveLength(0);
  });

  it("reports a revoked key as a reconnect, not a server fault", async () => {
    respond = () => json({ code: 401, message: "Unauthorized" }, 401);

    const failure = await submitRun({
      userId: "user-1",
      credential: CREDENTIAL,
      idempotencyKey: "attempt-revoked",
      spec: spec(),
    }).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(ApiRouteError);
    expect((failure as ApiRouteError).status).toBe(422);
    expect((failure as ApiRouteError).message).toContain("Kaggle settings");
  });

  it("keeps one user's retry from answering another user's submission", async () => {
    respond = (url) =>
      url.includes("GetKernelSessionStatus")
        ? json({ code: 404, message: "NotFound" }, 404)
        : json({ versionNumber: 9 });

    await submitRun({
      userId: "user-1",
      credential: CREDENTIAL,
      idempotencyKey: "shared-key",
      spec: spec(),
    });
    const other = await submitRun({
      userId: "user-2",
      credential: CREDENTIAL,
      idempotencyKey: "shared-key",
      spec: spec(),
    });

    expect(other.duplicate).toBe(false);
    expect(calls.filter((call) => call.url.endsWith("/kernels/push"))).toHaveLength(2);
  });
});

describe("reading a run's log", () => {
  it("falls back to the stored log when the stream is unavailable", async () => {
    respond = (url) =>
      url.includes("logs/stream")
        ? json({ code: 403, message: "Forbidden" }, 403)
        : json({ log: "training finished", files: [] });

    const logs = await readRunLogs(CREDENTIAL, "revanth/my-notebook", "v2");

    expect(logs.log).toBe("training finished");
    expect(logs.truncated).toBe(false);
  });

  it("keeps the stored log when the live stream is refused a permission", async () => {
    respond = (url) =>
      url.includes("logs/stream")
        ? json({ code: 403, message: "Permission 'kernels.get' was denied" }, 403)
        : json({ log: "epoch 9 done", files: [] });

    await expect(readRunLogs(CREDENTIAL, "revanth/my-notebook", "v2")).resolves.toMatchObject({
      log: "epoch 9 done",
    });
  });

  it("refuses another account's notebook before calling Kaggle", async () => {
    const failure = await readRunLogs(CREDENTIAL, "someone-else/their-notebook", "v2").catch(
      (error: unknown) => error,
    );

    expect(failure).toBeInstanceOf(ApiRouteError);
    expect((failure as ApiRouteError).status).toBe(403);
    expect(calls).toHaveLength(0);
  });
});

describe("explaining a permission refusal", () => {
  const refusal = () => json({ code: 403, message: "Permission 'kernels.get' was denied" }, 403);

  it("points at the token when Kaggle lets the notebook list through but not the run", async () => {
    respond = (url) =>
      url.includes("/kernels/list") ? json([{ ref: "revanth/my-notebook" }]) : refusal();

    const failure = await readRunStatus(CREDENTIAL, "revanth/my-notebook", "v2").catch(
      (error: unknown) => error,
    );

    expect(failure).toBeInstanceOf(ApiRouteError);
    expect((failure as ApiRouteError).status).toBe(403);
    expect((failure as ApiRouteError).message).toContain("Create a new API token");
    expect((failure as ApiRouteError).message).toContain("kernels.get");
  });

  it("keeps Kaggle's own words when the account's list comes back empty", async () => {
    // An empty list under the name EmptyFace holds proves nothing, so nothing is claimed from it.
    respond = (url) => (url.includes("/kernels/list") ? json([]) : refusal());

    const failure = await readRunStatus(CREDENTIAL, "revanth/helllo", "v1").catch(
      (error: unknown) => error,
    );

    expect((failure as ApiRouteError).status).toBe(403);
    expect((failure as ApiRouteError).message).toContain("kernels.get");
    expect((failure as ApiRouteError).message).not.toContain("does not list");
  });

  it("names the account the notebook is really under", async () => {
    const mismatched = { username: "revanthboina019", key: "abcdef1234567890abcdef" };
    respond = (url) =>
      url.includes("/kernels/list")
        ? url.includes("user=revanthboina019")
          ? json([])
          : json([{ ref: "revanthboina/helllo" }])
        : refusal();

    const failure = await readRunStatus(mismatched, "revanthboina019/helllo", "v1").catch(
      (error: unknown) => error,
    );

    expect((failure as ApiRouteError).status).toBe(404);
    expect((failure as ApiRouteError).message).toContain("revanthboina/helllo");
    expect((failure as ApiRouteError).message).toContain(
      "Reconnect with the Kaggle username revanthboina",
    );
  });

  it("says the notebook is gone when the account's list does not have it", async () => {
    respond = (url) =>
      url.includes("/kernels/list") ? json([{ ref: "revanth/something-else" }]) : refusal();

    const failure = await readRunOutputs(CREDENTIAL, "revanth/my-notebook", "v2").catch(
      (error: unknown) => error,
    );

    expect(failure).toBeInstanceOf(ApiRouteError);
    expect((failure as ApiRouteError).status).toBe(404);
    expect((failure as ApiRouteError).message).toContain("does not list revanth/my-notebook");
  });
});

describe("stopping a run", () => {
  it("looks for a session id before giving up on a run that has none stored", async () => {
    respond = (url) => {
      if (url.includes("KernelsApiService") && url.endsWith("GetKernelSessionStatus")) {
        return json({ status: "RUNNING", kernelSessionId: 4242 });
      }
      if (url.endsWith("CancelKernelSession")) return json({});
      return json({ status: "RUNNING" });
    };

    const answer = await requestRunCancel(CREDENTIAL, "revanth/my-notebook", "v2", null);

    expect(answer.cancelled).toBe(true);
    expect(calls.some((call) => call.url.endsWith("/CancelKernelSession"))).toBe(true);
    expect(calls.some((call) => call.url.includes("GetKernelSessionStatus"))).toBe(true);
  });

  it("says plainly when Kaggle named no session at all", async () => {
    respond = () => json({ status: "RUNNING" });

    const failure = await requestRunCancel(CREDENTIAL, "revanth/my-notebook", "v2", null).catch(
      (error: unknown) => error,
    );

    expect((failure as ApiRouteError).status).toBe(409);
    expect((failure as ApiRouteError).message).toContain("numeric id");
    expect((failure as ApiRouteError).message).toContain("kaggle.com");
    expect(calls.some((call) => call.url.endsWith("/CancelKernelSession"))).toBe(false);
  });
});
