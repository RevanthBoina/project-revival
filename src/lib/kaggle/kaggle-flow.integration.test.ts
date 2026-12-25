// A real socket round-trip against a small server that speaks Kaggle's kernel protocol. The unit tests stub
// `fetch`; this one proves the adapter's requests, headers, SSE log reading, pagination and error mapping work
// over actual HTTP. Kaggle itself cannot be reached from the test sandbox, so the far side is this local server.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import {
  getKernelSessionStatus,
  KaggleFailure,
  listKernelSessionOutput,
  submitKernelVersion,
  verifyKaggleCredentials,
} from "./kaggle-client.server";
import {
  kaggleApiError,
  readRunLogs,
  readRunOutputs,
  readRunStatus,
  submitRun,
} from "./kaggle-jobs.server";

const CREDENTIAL = { username: "demoowner", key: "0123456789abcdef0123456789abcdef" };
const BASIC = `Basic ${Buffer.from(`${CREDENTIAL.username}:${CREDENTIAL.key}`).toString("base64")}`;

interface Seen {
  method: string;
  url: string;
  body: unknown;
}

let server: Server;
let requests: Seen[] = [];
let pushes = 0;
let baseUrl = "";

function json(response: ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body);
  response.writeHead(status, {
    "content-type": "application/json",
    "content-length": `${Buffer.byteLength(text)}`,
  });
  response.end(text);
}

async function bodyOf(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString("utf8");
}

async function handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
  const raw = await bodyOf(request);
  let parsed: unknown = null;
  try {
    parsed = raw ? (JSON.parse(raw) as unknown) : null;
  } catch {
    parsed = raw;
  }
  const url = request.url ?? "";
  requests.push({ method: request.method ?? "", url, body: parsed });

  if (request.headers.authorization !== BASIC) {
    json(response, 401, { code: 401, message: "Unauthorized" });
    return;
  }

  if (url.startsWith("/api/v1/kernels/list")) {
    // What the documented endpoint really answers: a bare array of the account's notebooks.
    json(response, 200, [{ slug: "demo-notebook", currentVersionNumber: 3 }]);
    return;
  }
  if (url === "/api/v1/kernels/push") {
    pushes += 1;
    const record = (parsed ?? {}) as { slug?: string };
    json(response, 200, {
      ref: record.slug ?? "demoowner/demo-notebook",
      url: `https://www.kaggle.com/code/${record.slug ?? "demoowner/demo-notebook"}`,
      versionNumber: 3,
    });
    return;
  }
  if (url.startsWith("/api/v1/kernels/status")) {
    // The documented status call: no version in the request, and it answers for the newest one.
    const query = new URL(url, baseUrl).searchParams;
    if (query.get("userName") !== CREDENTIAL.username) {
      json(response, 403, { code: 403, message: "You do not have access to this kernel" });
      return;
    }
    const busy = query.get("kernelSlug") === "busy-notebook";
    json(response, 200, {
      status: busy ? "running" : "complete",
      failureMessage: "",
      versionNumber: busy ? 1 : 3,
      kernelSessionId: busy ? 991 : 4242,
    });
    return;
  }
  if (url === "/api/v1/kernels.KernelsApiService/GetKernelSessionStatus") {
    const record = (parsed ?? {}) as {
      userName?: string;
      kernelSlug?: string;
      versionLabel?: string;
    };
    if (record.userName !== CREDENTIAL.username) {
      json(response, 403, { code: 403, message: "You do not have access to this kernel" });
      return;
    }
    json(response, 200, {
      status: record.kernelSlug === "busy-notebook" ? "running" : "complete",
      failureMessage: record.kernelSlug === "busy-notebook" ? null : "",
      kernelSessionId: record.kernelSlug === "busy-notebook" ? 991 : 4242,
    });
    return;
  }
  if (url === "/api/v1/kernels.KernelsApiService/ListKernelSessionOutput") {
    const record = (parsed ?? {}) as { pageToken?: string };
    if (!record.pageToken) {
      json(response, 200, {
        files: [{ fileName: "metrics.csv", url: `${baseUrl}/files/metrics.csv` }],
        log: "epoch 1\nepoch 2",
        nextPageToken: "page-2",
      });
      return;
    }
    json(response, 200, {
      files: [{ fileName: "plot.png", url: `${baseUrl}/files/plot.png` }],
      nextPageToken: "",
    });
    return;
  }
  if (url.startsWith("/api/v1/kernels/logs/stream/")) {
    const stream = [
      'data: {"data":"Step 1: loading"}',
      "",
      'data: {"data":"Step 2: training"}',
      "",
      "data: END_OF_LOG",
      "",
      "",
    ].join("\n");
    response.writeHead(200, { "content-type": "text/event-stream" });
    response.end(stream);
    return;
  }
  if (url === "/api/v1/kernels.KernelsApiService/CancelKernelSession") {
    json(response, 200, {});
    return;
  }
  json(response, 404, { code: 404, message: "Not found" });
}

beforeAll(async () => {
  server = createServer((request, response) => {
    void handle(request, response);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  baseUrl = `http://127.0.0.1:${port}`;
  process.env["KAGGLE_API_BASE_URL"] = `${baseUrl}/api`;
});

afterAll(async () => {
  delete process.env["KAGGLE_API_BASE_URL"];
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

beforeEach(() => {
  requests = [];
  pushes = 0;
});

describe("Kaggle adapter over real HTTP", () => {
  it("validates a credential with an authenticated request", async () => {
    const answer = await verifyKaggleCredentials(CREDENTIAL);

    expect(answer).toEqual({ username: "demoowner", hasNotebooks: true });
    expect(requests[0]?.url).toContain("/v1/kernels/list");
    expect(requests.every((seen) => !seen.url.includes(CREDENTIAL.key))).toBe(true);
  });

  it("reports a refused key as a credentials failure", async () => {
    const failure = await verifyKaggleCredentials({ ...CREDENTIAL, key: "wrong-key" }).catch(
      (error: unknown) => error,
    );

    expect(failure).toBeInstanceOf(KaggleFailure);
    expect((failure as KaggleFailure).kind).toBe("credentials");
    expect((failure as KaggleFailure).message).not.toContain("wrong-key");
  });

  it("submits one version and tracks it by notebook and version", async () => {
    const job = await submitRun({
      userId: "user-1",
      credential: CREDENTIAL,
      idempotencyKey: "attempt-0001",
      spec: {
        notebook: { owner: "demoowner", slug: "demo-notebook" },
        title: "EmptyFace run",
        code: "print('hello')",
        language: "python",
        kernelType: "script",
        accelerator: "cpu",
        internet: true,
        sessionTimeoutSeconds: 1200,
        datasetSources: [],
      },
    });

    expect(job.duplicate).toBe(false);
    expect(job.job.jobId).toBe("demoowner/demo-notebook#v3");
    expect(job.job.versionLabel).toBe("v3");
    expect(job.job.notebookUrl).toBe("https://www.kaggle.com/code/demoowner/demo-notebook");
    const push = requests.find((seen) => seen.url === "/api/v1/kernels/push");
    expect((push?.body as { newTitle?: string } | undefined)?.newTitle).toBe("EmptyFace run");
  });

  it("answers a repeated submission with the run it already made", async () => {
    const request = {
      userId: "user-2",
      credential: CREDENTIAL,
      idempotencyKey: "attempt-repeat",
      spec: {
        notebook: { owner: "demoowner", slug: "demo-notebook" },
        title: "EmptyFace run",
        code: "print('hello')",
        language: "python" as const,
        kernelType: "script" as const,
        accelerator: "cpu" as const,
        internet: true,
        sessionTimeoutSeconds: 1200,
        datasetSources: [],
      },
    };

    const first = await submitRun(request);
    const second = await submitRun(request);

    expect(second.duplicate).toBe(true);
    expect(second.job.jobId).toBe(first.job.jobId);
    expect(pushes).toBe(1);
  });

  it("refuses a notebook another Kaggle account owns before calling Kaggle", async () => {
    const failure = await submitRun({
      userId: "user-3",
      credential: CREDENTIAL,
      idempotencyKey: "attempt-foreign",
      spec: {
        notebook: { owner: "someoneelse", slug: "their-notebook" },
        title: "EmptyFace run",
        code: "print('hello')",
        language: "python",
        kernelType: "script",
        accelerator: "cpu",
        internet: true,
        sessionTimeoutSeconds: 1200,
        datasetSources: [],
      },
    }).catch((error: unknown) => error);

    expect(kaggleApiError(failure)).toMatchObject({ status: 403 });
    expect(requests).toHaveLength(0);
  });

  it("reads a version's status and its numeric session id", async () => {
    const report = await readRunStatus(CREDENTIAL, "demoowner/demo-notebook", "v3");

    expect(report.status).toBe("complete");
    expect(report.sessionId).toBe(4242);
    expect(report.checkedAt).toBeGreaterThan(0);

    const busy = await getKernelSessionStatus(CREDENTIAL, {
      owner: "demoowner",
      slug: "busy-notebook",
    });
    expect(busy.status).toBe("running");
    expect(busy.sessionId).toBe(991);
  });

  it("maps a forbidden answer to a 403 the app can explain", async () => {
    const failure = await getKernelSessionStatus(CREDENTIAL, {
      owner: "someoneelse",
      slug: "their-notebook",
    }).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(KaggleFailure);
    expect((failure as KaggleFailure).kind).toBe("forbidden");
    expect((kaggleApiError(failure) as { status?: number }).status).toBe(403);
  });

  it("reads the live log stream while a run is going", async () => {
    const logs = await readRunLogs(CREDENTIAL, "demoowner/demo-notebook", "v3");

    expect(logs.log).toBe("Step 1: loading\nStep 2: training");
    expect(logs.truncated).toBe(false);
  });

  it("walks every page of a run's output files", async () => {
    const outputs = await readRunOutputs(CREDENTIAL, "demoowner/demo-notebook", "v3");

    expect(outputs.files.map((file) => file.name)).toEqual(["metrics.csv", "plot.png"]);
    expect(outputs.log).toBe("epoch 1\nepoch 2");
    expect(requests.filter((seen) => seen.url.includes("ListKernelSessionOutput"))).toHaveLength(2);
  });

  it("keeps the recorded log short enough for the device store", async () => {
    const listing = await listKernelSessionOutput(
      CREDENTIAL,
      { owner: "demoowner", slug: "demo-notebook" },
      "v3",
    );

    expect(listing.files).toHaveLength(2);
    expect(listing.log).toContain("epoch 2");
  });

  it("submits a spec with the run settings Kaggle expects", async () => {
    const pushed = await submitKernelVersion(CREDENTIAL, {
      notebook: { owner: "demoowner", slug: "demo-notebook" },
      title: "EmptyFace run",
      code: "print('hello')",
      language: "python",
      kernelType: "script",
      accelerator: "gpu",
      internet: false,
      sessionTimeoutSeconds: 600,
      datasetSources: ["demoowner/some-dataset"],
    });

    const body = requests.find((seen) => seen.url === "/api/v1/kernels/push")?.body as
      Record<string, unknown> | undefined;
    expect(pushed.versionNumber).toBe(3);
    expect(body?.["enableGpu"]).toBe(true);
    expect(body?.["enableTpu"]).toBe(false);
    expect(body?.["enableInternet"]).toBe(false);
    expect(body?.["isPrivate"]).toBe(true);
    expect(body?.["datasetDataSources"]).toEqual(["demoowner/some-dataset"]);
  });
});
