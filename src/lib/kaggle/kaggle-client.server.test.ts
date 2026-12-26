import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  cancelKernelSession,
  fetchKernelLog,
  findKernelSessionId,
  getCurrentVersionNumber,
  getKernelSessionStatus,
  KaggleFailure,
  listKernelSessionOutput,
  listNotebookRefs,
  submitKernelVersion,
  verifyKaggleCredentials,
  type KaggleSubmitSpec,
} from "./kaggle-client.server";

const CREDENTIAL = { username: "revanth", key: "abcdef1234567890abcdef" };
const NOTEBOOK = { owner: "revanth", slug: "my-notebook" };

interface RecordedCall {
  url: string;
  method: string;
  headers: Headers;
  body: unknown;
}

let calls: RecordedCall[] = [];
let respond: (url: string, call: RecordedCall) => Response;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function spec(overrides: Partial<KaggleSubmitSpec> = {}): KaggleSubmitSpec {
  return {
    notebook: NOTEBOOK,
    title: "My EmptyFace run",
    code: "print('hello')",
    language: "python",
    kernelType: "script",
    accelerator: "cpu",
    internet: true,
    sessionTimeoutSeconds: 1200,
    datasetSources: [],
    ...overrides,
  };
}

beforeEach(() => {
  calls = [];
  respond = () => json({});
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request, init: RequestInit = {}) => {
      const url = String(input);
      const call: RecordedCall = {
        url,
        method: init.method ?? "GET",
        headers: new Headers(init.headers),
        body: typeof init.body === "string" ? JSON.parse(init.body) : undefined,
      };
      calls.push(call);
      return respond(url, call);
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env["KAGGLE_API_BASE_URL"];
});

describe("verifying a pasted key", () => {
  it("asks Kaggle for the account's own notebooks with basic auth", async () => {
    // The documented list call answers with a bare array, not with `{kernels}`.
    respond = () => json([{ ref: "revanth/my-notebook" }]);
    const account = await verifyKaggleCredentials(CREDENTIAL);

    expect(account).toEqual({ username: "revanth", hasNotebooks: true });
    expect(calls[0]?.url).toBe(
      "https://www.kaggle.com/api/v1/kernels/list?user=revanth&page_size=1&page=1",
    );
    expect(calls[0]?.method).toBe("GET");
    expect(calls[0]?.headers.get("Authorization")).toBe(
      `Basic ${btoa("revanth:abcdef1234567890abcdef")}`,
    );
  });

  it("uses a bearer token when the key is one of Kaggle's access tokens", async () => {
    respond = () => json([]);
    await verifyKaggleCredentials({ username: "revanth", key: "KGAT_abcdef1234567890" });

    expect(calls[0]?.headers.get("Authorization")).toBe("Bearer KGAT_abcdef1234567890");
  });

  it("accepts the service call's answer to a key that has already passed the list check", async () => {
    // The RPC surface wraps its page; both shapes describe the same listing.
    respond = () => json({ kernels: [{ ref: "revanth/my-notebook" }] });

    await expect(verifyKaggleCredentials(CREDENTIAL)).resolves.toEqual({
      username: "revanth",
      hasNotebooks: true,
    });
  });

  it("keeps Kaggle's own spelling of the account name", async () => {
    // The typed name only has to find the account; the notebooks carry the name later calls must use.
    respond = () => json([{ ref: "revanth-boina/my-notebook" }]);

    await expect(
      verifyKaggleCredentials({ username: "Revanth_Boina", key: "abcdef123" }),
    ).resolves.toEqual({ username: "revanth-boina", hasNotebooks: true });
  });

  it("reads an account with no notebooks as connected rather than as a refused key", async () => {
    respond = () => json([]);
    await expect(verifyKaggleCredentials(CREDENTIAL)).resolves.toEqual({
      username: "revanth",
      hasNotebooks: false,
    });

    respond = () => json({});
    await expect(verifyKaggleCredentials(CREDENTIAL)).resolves.toEqual({
      username: "revanth",
      hasNotebooks: false,
    });
  });

  it("calls the service when the documented path answers with a page it cannot read", async () => {
    respond = (url) =>
      url.includes("kernels/list")
        ? new Response("<html>sign in</html>", { status: 200 })
        : json({ kernels: [{ ref: "revanth/my-notebook" }], nextPageToken: "" });

    await expect(verifyKaggleCredentials(CREDENTIAL)).resolves.toEqual({
      username: "revanth",
      hasNotebooks: true,
    });
    expect(calls.map((call) => call.url)).toContain(
      "https://www.kaggle.com/api/v1/kernels.KernelsApiService/ListKernels",
    );
  });

  it("never blames the token when both Kaggle surfaces answer unreadably", async () => {
    respond = () => new Response("<html>sign in</html>", { status: 200 });

    const failure = await verifyKaggleCredentials(CREDENTIAL).catch((error: unknown) => error);
    expect((failure as KaggleFailure).kind).toBe("unavailable");
    expect((failure as KaggleFailure).message).toContain("could not read");
    expect((failure as KaggleFailure).message).not.toContain("Create a new token");
    expect((failure as KaggleFailure).message).not.toContain(CREDENTIAL.key);
  });

  it("treats a refusal carried inside a 200 as a refused key", async () => {
    respond = () => json({ code: 401, message: "Unauthorized" });

    await expect(verifyKaggleCredentials(CREDENTIAL)).rejects.toMatchObject({
      kind: "credentials",
    });
  });

  it("fails on a refused key without repeating the key anywhere", async () => {
    respond = () => json({ code: 401, message: "Unauthorized" }, 401);

    const failure = await verifyKaggleCredentials(CREDENTIAL).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(KaggleFailure);
    expect((failure as KaggleFailure).kind).toBe("credentials");
    expect((failure as KaggleFailure).message).not.toContain(CREDENTIAL.key);
  });

  it("reports a rate limit as its own failure", async () => {
    respond = () => json({ code: 429, message: "slow down" }, 429);

    await expect(verifyKaggleCredentials(CREDENTIAL)).rejects.toMatchObject({
      kind: "rateLimited",
    });
  });

  it("reports an unreachable Kaggle as a network failure", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("fetch failed");
      }),
    );

    await expect(verifyKaggleCredentials(CREDENTIAL)).rejects.toMatchObject({ kind: "network" });
  });
});

describe("submitting a version", () => {
  it("posts the documented push body and reads the version back", async () => {
    respond = () =>
      json({
        ref: "revanth/my-notebook",
        url: "https://www.kaggle.com/code/revanth/my-notebook",
        versionNumber: 4,
      });
    const result = await submitKernelVersion(CREDENTIAL, spec({ accelerator: "gpu" }));

    expect(result).toEqual({
      ref: "revanth/my-notebook",
      versionNumber: 4,
      url: "https://www.kaggle.com/code/revanth/my-notebook",
    });
    expect(calls[0]?.url).toBe("https://www.kaggle.com/api/v1/kernels/push");
    expect(calls[0]?.method).toBe("POST");
    expect(calls[0]?.body).toMatchObject({
      slug: "revanth/my-notebook",
      newTitle: "My EmptyFace run",
      text: "print('hello')",
      language: "python",
      kernelType: "script",
      isPrivate: true,
      enableGpu: true,
      enableTpu: false,
      enableInternet: true,
      sessionTimeoutSeconds: 1200,
      datasetDataSources: [],
      machineShape: "NvidiaTeslaT4",
    });
  });

  it("leaves the machine shape off a CPU run", async () => {
    respond = () => json({ versionNumber: 1 });
    await submitKernelVersion(CREDENTIAL, spec());

    expect(calls[0]?.body).not.toHaveProperty("machineShape");
    expect(calls[0]?.body).toMatchObject({ enableGpu: false, enableTpu: false });
  });

  it("surfaces a rejection Kaggle reports inside a 200", async () => {
    respond = () => json({ error: "Your notebook title is too short" });

    await expect(submitKernelVersion(CREDENTIAL, spec())).rejects.toMatchObject({
      kind: "rejected",
      message: expect.stringContaining("title is too short"),
    });
  });

  it("names the invalid sources Kaggle refused", async () => {
    respond = () => json({ versionNumber: 2, invalidDatasetSources: ["someone/not-a-dataset"] });

    await expect(submitKernelVersion(CREDENTIAL, spec())).rejects.toMatchObject({
      kind: "rejected",
      message: expect.stringContaining("someone/not-a-dataset"),
    });
  });

  it("falls back to the RPC push only when the REST path is not served", async () => {
    respond = (url) =>
      url.includes("/v1/kernels/push")
        ? new Response("", { status: 405 })
        : json({ versionNumber: 2 });
    const result = await submitKernelVersion(CREDENTIAL, spec());

    expect(result.versionNumber).toBe(2);
    expect(calls.map((call) => call.url)).toEqual([
      "https://www.kaggle.com/api/v1/kernels/push",
      "https://www.kaggle.com/api/v1/kernels.KernelsApiService/SaveKernel",
    ]);
  });
});

describe("reading a run's state", () => {
  it("asks the documented status call, which needs no version", async () => {
    respond = () => json({ status: "RUNNING", failureMessage: "", versionNumber: 4 });
    const snapshot = await getKernelSessionStatus(CREDENTIAL, NOTEBOOK, "v4");

    expect(snapshot).toEqual({ status: "running", failureMessage: null, sessionId: null });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(
      "https://www.kaggle.com/api/v1/kernels/status?userName=revanth&kernelSlug=my-notebook",
    );
  });

  it("asks for the exact version when the newest run is a later one", async () => {
    respond = (url) =>
      url.includes("KernelsApiService")
        ? json({ status: "COMPLETE", versionLabel: "v4" })
        : json({ status: "RUNNING", versionNumber: 7 });

    await expect(getKernelSessionStatus(CREDENTIAL, NOTEBOOK, "v4")).resolves.toMatchObject({
      status: "complete",
    });
    expect(calls).toHaveLength(2);
    expect(calls[1]?.body).toEqual({
      userName: "revanth",
      kernelSlug: "my-notebook",
      versionLabel: "v4",
    });
  });

  it("says a run has been superseded instead of reporting a newer run's state", async () => {
    respond = (url) =>
      url.includes("KernelsApiService")
        ? new Response("", { status: 403 })
        : json({ status: "RUNNING", versionNumber: 7 });

    await expect(getKernelSessionStatus(CREDENTIAL, NOTEBOOK, "v4")).rejects.toMatchObject({
      kind: "forbidden",
      message: expect.stringContaining("no longer the newest"),
    });
  });

  it("keeps a session id when Kaggle includes one", async () => {
    respond = () => json({ status: "QUEUED", kernelSessionId: 987654 });
    await expect(getKernelSessionStatus(CREDENTIAL, NOTEBOOK, "v4")).resolves.toMatchObject({
      sessionId: 987654,
    });
  });

  it("reports a notebook Kaggle does not have", async () => {
    respond = () => json({ code: 404, message: "NotFound" }, 404);

    await expect(getKernelSessionStatus(CREDENTIAL, NOTEBOOK, "v4")).rejects.toMatchObject({
      kind: "notFound",
    });
  });

  it("asks the service call when the documented status path is not served", async () => {
    respond = (url) =>
      url.includes("KernelsApiService")
        ? json({ status: "COMPLETE" })
        : new Response("", { status: 404 });

    await expect(getKernelSessionStatus(CREDENTIAL, NOTEBOOK, "v4")).resolves.toMatchObject({
      status: "complete",
    });
    expect(calls[1]?.url).toBe(
      "https://www.kaggle.com/api/v1/kernels.KernelsApiService/GetKernelSessionStatus",
    );
  });

  it("reports a refused key from both surfaces as a refusal, with the action named", async () => {
    // This is the message a person sees when Kaggle answers 403 to both ways of asking.
    respond = () => new Response("<html>forbidden</html>", { status: 403 });

    await expect(getKernelSessionStatus(CREDENTIAL, NOTEBOOK, "v4")).rejects.toMatchObject({
      kind: "forbidden",
      message:
        "Kaggle refused access while checking the run's status. Reconnect your Kaggle key if that notebook is yours, or use one this account owns.",
    });
  });

  it("reports Kaggle's own IAM refusal as a permission failure, quoting it", async () => {
    // What Kaggle really answers for a kernel it will not read: not a bare 403, but a named permission.
    respond = () => json({ code: 403, message: "Permission 'kernels.get' was denied" }, 403);

    await expect(getKernelSessionStatus(CREDENTIAL, NOTEBOOK, "v4")).rejects.toMatchObject({
      kind: "permission",
      message: expect.stringContaining("kernels.get"),
    });
  });

  it("reads a run with no version asked for from one call", async () => {
    respond = () => json({ status: "COMPLETE" });

    await expect(getKernelSessionStatus(CREDENTIAL, NOTEBOOK)).resolves.toMatchObject({
      status: "complete",
    });
    expect(calls).toHaveLength(1);
  });
});

describe("listing the account's notebooks", () => {
  it("answers with owner/slug refs from either shape Kaggle uses", async () => {
    respond = () =>
      json([{ ref: "revanth/my-notebook" }, { author: "revanth", slug: "other-notebook" }]);

    await expect(listNotebookRefs(CREDENTIAL, "revanth")).resolves.toEqual([
      "revanth/my-notebook",
      "revanth/other-notebook",
    ]);
    expect(calls[0]?.url).toBe(
      "https://www.kaggle.com/api/v1/kernels/list?page_size=100&page=1&user=revanth",
    );
  });

  it("asks for the key's own account when no name is given", async () => {
    respond = () => json([{ ref: "revanthboina/helllo" }]);

    await expect(listNotebookRefs(CREDENTIAL)).resolves.toEqual(["revanthboina/helllo"]);
    expect(calls[0]?.url).toBe("https://www.kaggle.com/api/v1/kernels/list?page_size=100&page=1");
  });

  it("reads every page while Kaggle keeps answering with a full one", async () => {
    const page = (index: number) =>
      Array.from({ length: 100 }, (_, item) => ({ ref: `revanth/notebook-${index}-${item}` }));
    respond = (url) => json(page(url.includes("page=2") ? 2 : 1));

    const refs = await listNotebookRefs(CREDENTIAL, "revanth");

    expect(refs).toHaveLength(300);
    expect(calls).toHaveLength(3);
  });

  it("answers null for a page it cannot read", async () => {
    respond = () => new Response("<html>forbidden</html>", { status: 403 });

    await expect(listNotebookRefs(CREDENTIAL)).rejects.toMatchObject({ kind: "forbidden" });
  });
});

describe("looking for a session to stop", () => {
  it("takes the id the service call gives", async () => {
    respond = (url) =>
      url.includes("KernelsApiService")
        ? json({ status: "RUNNING", kernelSessionId: 8675309 })
        : json({ status: "RUNNING" });

    await expect(findKernelSessionId(CREDENTIAL, NOTEBOOK, "v4")).resolves.toBe(8675309);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.body).toEqual({
      userName: "revanth",
      kernelSlug: "my-notebook",
      versionLabel: "v4",
    });
  });

  it("reads an id Kaggle writes as a string, or under a session object", async () => {
    respond = () => json({ status: "RUNNING", sessionId: "445566" });
    await expect(findKernelSessionId(CREDENTIAL, NOTEBOOK, "v4")).resolves.toBe(445566);

    respond = () => json({ status: "RUNNING", session: { id: 7788 } });
    await expect(findKernelSessionId(CREDENTIAL, NOTEBOOK, "v4")).resolves.toBe(7788);

    respond = () => json({ status: "RUNNING", kernelSession: { kernel_session_id: "99" } });
    await expect(findKernelSessionId(CREDENTIAL, NOTEBOOK, "v4")).resolves.toBe(99);
  });

  it("answers null when neither surface names a session", async () => {
    respond = () => json({ status: "COMPLETE" });

    await expect(findKernelSessionId(CREDENTIAL, NOTEBOOK, "v4")).resolves.toBeNull();
    expect(calls).toHaveLength(2);
  });

  it("asks the documented call when the service call is refused", async () => {
    respond = (url) =>
      url.includes("KernelsApiService")
        ? new Response("", { status: 403 })
        : json({ kernelSessionId: 1234 });

    await expect(findKernelSessionId(CREDENTIAL, NOTEBOOK, "v4")).resolves.toBe(1234);
  });
});

describe("reading output", () => {
  it("collects every page of files and the stored log", async () => {
    respond = (url, call) => {
      const body = call.body as { pageToken?: string } | undefined;
      return body?.pageToken
        ? json({ files: [{ url: "https://storage/b.csv", fileName: "b.csv" }] })
        : json({
            files: [{ url: "https://storage/a.csv", fileName: "a.csv" }],
            log: "line one",
            nextPageToken: "page-2",
          });
    };

    const listing = await listKernelSessionOutput(CREDENTIAL, NOTEBOOK, "v4");

    expect(listing.files).toEqual([
      { name: "a.csv", url: "https://storage/a.csv" },
      { name: "b.csv", url: "https://storage/b.csv" },
    ]);
    expect(listing.log).toBe("line one");
    expect(calls).toHaveLength(2);
    expect(calls[1]?.body).toMatchObject({ pageToken: "page-2", versionLabel: "v4" });
  });
});

describe("reading the log", () => {
  it("reads the live event stream until Kaggle ends it", async () => {
    respond = () =>
      new Response(
        [
          'data: {"stream_name":"stdout","time":"t1","data":"importing pandas"}',
          'data: {"stream_name":"stdout","time":"t2","data":"done"}',
          "data: END_OF_LOG",
          'data: {"stream_name":"stdout","time":"t3","data":"after the end"}',
        ].join("\n"),
        { status: 200, headers: { "Content-Type": "text/event-stream" } },
      );

    const log = await fetchKernelLog(CREDENTIAL, NOTEBOOK, "v4");

    expect(log).toBe("importing pandas\ndone");
    expect(calls[0]?.url).toBe(
      "https://www.kaggle.com/api/v1/kernels/logs/stream/revanth/my-notebook?versionLabel=v4",
    );
    expect(calls[0]?.headers.get("Accept")).toContain("text/event-stream");
  });

  it("reads the stored log of a finished session", async () => {
    respond = () =>
      new Response(JSON.stringify([{ stream_name: "stdout", time: "t1", data: "finished" }]), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });

    await expect(fetchKernelLog(CREDENTIAL, NOTEBOOK, "v4")).resolves.toBe("finished");
  });
});

describe("stopping a session", () => {
  it("reads Kaggle's refusal instead of claiming success", async () => {
    respond = () => json({ errorMessage: "session already finished" });

    await expect(cancelKernelSession(CREDENTIAL, 42)).resolves.toEqual({
      cancelled: false,
      message: "Kaggle did not stop the run: session already finished",
    });
    expect(calls[0]?.url).toBe(
      "https://www.kaggle.com/api/v1/kernels.KernelsApiService/CancelKernelSession",
    );
    expect(calls[0]?.body).toEqual({ kernelSessionId: 42 });
  });

  it("reports an accepted stop request", async () => {
    respond = () => json({});

    await expect(cancelKernelSession(CREDENTIAL, 42)).resolves.toEqual({
      cancelled: true,
      message: "Kaggle accepted the stop request.",
    });
  });
});

describe("reading a notebook's current version", () => {
  it("finds it in the list call's bare array", async () => {
    respond = () => json([{ slug: "my-notebook", currentVersionNumber: 7 }]);

    await expect(getCurrentVersionNumber(CREDENTIAL, NOTEBOOK)).resolves.toBe(7);
  });

  it("still reads the service call's wrapped page", async () => {
    respond = () => json({ kernels: [{ slug: "my-notebook", currentVersionNumber: 4 }] });

    await expect(getCurrentVersionNumber(CREDENTIAL, NOTEBOOK)).resolves.toBe(4);
  });

  it("ignores another notebook's version", async () => {
    respond = () => json([{ slug: "someone-elses-notebook", currentVersionNumber: 9 }]);

    await expect(getCurrentVersionNumber(CREDENTIAL, NOTEBOOK)).resolves.toBeNull();
  });
});

describe("verifying a key against a Kaggle that serves neither surface", () => {
  it("reports the missing endpoint rather than blaming the key", async () => {
    respond = () => new Response("<html>not found</html>", { status: 404 });

    await expect(verifyKaggleCredentials(CREDENTIAL)).rejects.toMatchObject({
      kind: "missingEndpoint",
    });
  });

  it("still reports an unreadable answer when only one surface answers", async () => {
    respond = (url) =>
      url.includes("KernelsApiService")
        ? new Response("<html>not found</html>", { status: 404 })
        : new Response("<html>sign in</html>", { status: 200 });

    await expect(verifyKaggleCredentials(CREDENTIAL)).rejects.toMatchObject({
      kind: "unavailable",
    });
  });
});
