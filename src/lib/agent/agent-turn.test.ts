import { describe, expect, it } from "vitest";

import { runAgentTurn, toolLabel } from "../../../expo/lib/agent/turn";
import type {
  KaggleToolRuntime,
  CreateNotebookRequest,
  CancelView,
  JobLogsView,
  JobStatusView,
  SavedOutputsView,
} from "../../../expo/lib/agent/tools";
import type { KaggleAgentSnapshot } from "../../../expo/lib/agent/prompt";
import type { ChatRequestMessage, ChatStreamEvent } from "../../../expo/lib/chat-api-core";

const KEY = "KGAT_secretThatMustStayOut0123456789";

const SNAPSHOT: KaggleAgentSnapshot = {
  connected: true,
  username: "gpucalc",
  runs: [],
  activeRuns: 0,
  savedFiles: 0,
};

function runtime(overrides: Partial<KaggleToolRuntime> = {}): {
  runtime: KaggleToolRuntime;
  created: CreateNotebookRequest[];
} {
  const created: CreateNotebookRequest[] = [];
  const base: KaggleToolRuntime = {
    async snapshot() {
      return SNAPSHOT;
    },
    async createAndRun(request) {
      created.push(request);
      return {
        jobId: `${request.notebookRef}#v1`,
        title: request.title,
        status: "queued",
        versionLabel: "v1",
        notebookUrl: `https://www.kaggle.com/code/${request.notebookRef}`,
        duplicate: false,
      };
    },
    async jobStatus(jobId): Promise<JobStatusView> {
      return {
        jobId,
        title: "Run",
        status: "running",
        versionLabel: "v1",
        failureMessage: null,
        sessionId: null,
        checkedAt: Date.now(),
        notebookUrl: "https://www.kaggle.com/code/gpucalc/run",
      };
    },
    async jobLogs(jobId): Promise<JobLogsView> {
      return { jobId, status: "running", log: "line", truncated: false, failureMessage: null };
    },
    async saveOutputs(jobId): Promise<SavedOutputsView> {
      return { jobId, files: [], saved: 0, skipped: [] };
    },
    async cancel(jobId): Promise<CancelView> {
      return {
        jobId,
        cancelled: false,
        status: "running",
        message: "no session",
        sessionId: null,
        notebookUrl: "https://www.kaggle.com/code/gpucalc/run",
      };
    },
  };
  return { runtime: { ...base, ...overrides }, created };
}

/** A provider script: each call to the stream yields the next round of events. */
function scripted(rounds: ChatStreamEvent[][], seen: ChatRequestMessage[][] = []) {
  let round = 0;
  return async function* stream(request: {
    messages: ChatRequestMessage[];
    tools: unknown[];
  }): AsyncGenerator<ChatStreamEvent> {
    seen.push(request.messages);
    const events = rounds[round] ?? [];
    round += 1;
    for (const event of events) yield event;
  };
}

const CREATE_CALL: ChatStreamEvent = {
  type: "tool_calls",
  calls: [
    {
      id: "call_1",
      name: "kaggle_create_and_run_notebook",
      arguments: JSON.stringify({ title: "House prices", code: "print(1)", accelerator: "gpu" }),
    },
  ],
};

describe("a reply that runs a Kaggle command", () => {
  it("runs the command, feeds the result back, and streams the answer", async () => {
    const events: string[] = [];
    const texts: string[] = [];
    const seen: ChatRequestMessage[][] = [];
    const { runtime: fake, created } = runtime();

    const result = await runAgentTurn({
      systemPrompt: "You are EmptyFace.",
      messages: [{ role: "user", content: "Run my house prices notebook on a GPU." }],
      runtime: fake,
      stream: scripted(
        [
          [{ type: "text", text: "Starting it. " }, CREATE_CALL],
          [{ type: "text", text: "It is queued." }],
        ],
        seen,
      ),
      onText: (text) => texts.push(text),
      onEvent: (event) => events.push(`${event.tone}:${event.title}`),
    });

    expect(result.text).toBe("Starting it. It is queued.");
    expect(result.usedTools).toBe(true);
    expect(result.events).toHaveLength(1);
    expect(result.events[0]?.title).toBe("Starting notebook");
    expect(result.events[0]?.href).toBe("/kaggle-job?jobId=gpucalc%2Fhouse-prices%23v1");
    expect(created[0]?.accelerator).toBe("gpu");
    expect(texts.at(-1)).toBe("Starting it. It is queued.");
    expect(events).toEqual(["success:Starting notebook"]);

    // The first request carries the system prompt and the person's question; the second adds the tool exchange.
    expect(seen[0]?.[0]).toEqual({ role: "system", content: "You are EmptyFace." });
    const second = seen[1] ?? [];
    const toolMessage = second.find((message) => message.role === "tool");
    expect(toolMessage?.tool_call_id).toBe("call_1");
    expect(toolMessage?.content).toContain("Started gpucalc/house-prices#v1");
    const assistant = second.find((message) => message.role === "assistant");
    expect(assistant?.tool_calls?.[0]?.function.name).toBe("kaggle_create_and_run_notebook");
  });

  it("does not loop forever when the model keeps asking for commands", async () => {
    const { runtime: fake } = runtime();
    const seen: ChatRequestMessage[][] = [];

    const result = await runAgentTurn({
      systemPrompt: "You are EmptyFace.",
      messages: [{ role: "user", content: "keep going" }],
      runtime: fake,
      maxRounds: 3,
      stream: scripted([[CREATE_CALL], [CREATE_CALL], [CREATE_CALL], [CREATE_CALL]], seen),
      onText: () => undefined,
    });

    expect(seen).toHaveLength(3);
    expect(result.usedTools).toBe(true);
    expect(result.text).toBe("");
  });
});

describe("a reply without commands", () => {
  it("streams once and reports no tools", async () => {
    const { runtime: fake, created } = runtime();

    const result = await runAgentTurn({
      systemPrompt: "You are EmptyFace.",
      messages: [{ role: "user", content: "What is a dataframe?" }],
      runtime: fake,
      stream: scripted([[{ type: "text", text: "A table of columns." }]]),
      onText: () => undefined,
    });

    expect(result.text).toBe("A table of columns.");
    expect(result.usedTools).toBe(false);
    expect(result.events).toHaveLength(0);
    expect(created).toHaveLength(0);
  });

  it("passes a provider notice through to the screen", async () => {
    const notices: string[] = [];
    const { runtime: fake } = runtime();

    const result = await runAgentTurn({
      systemPrompt: "You are EmptyFace.",
      messages: [{ role: "user", content: "hi" }],
      runtime: fake,
      stream: scripted([
        [
          { type: "notice", text: "This model does not accept tools." },
          { type: "text", text: "Hello." },
        ],
      ]),
      onText: () => undefined,
      onNotice: (text) => notices.push(text),
    });

    expect(result.notices).toEqual(["This model does not accept tools."]);
    expect(notices).toHaveLength(1);
    expect(result.text).toBe("Hello.");
  });
});

describe("a command that fails", () => {
  it("still gives the model an answer to work with", async () => {
    const { runtime: fake } = runtime({
      async jobStatus() {
        throw new Error("Kaggle is rate limiting requests.");
      },
    });
    const seen: ChatRequestMessage[][] = [];

    const result = await runAgentTurn({
      systemPrompt: "You are EmptyFace.",
      messages: [{ role: "user", content: "how is it going?" }],
      runtime: fake,
      stream: scripted(
        [
          [
            {
              type: "tool_calls",
              calls: [
                {
                  id: "call_9",
                  name: "kaggle_get_job_status",
                  arguments: '{"jobId":"gpucalc/run#v1"}',
                },
              ],
            },
          ],
          [{ type: "text", text: "Kaggle is busy; I will try again in a minute." }],
        ],
        seen,
      ),
      onText: () => undefined,
    });

    expect(result.text).toContain("Kaggle is busy");
    expect(result.events[0]?.tone).toBe("error");
    const toolMessage = (seen[1] ?? []).find((message) => message.role === "tool");
    expect(toolMessage?.content).toContain("rate limiting");
  });
});

describe("labels", () => {
  it("names every command in plain language", () => {
    expect(toolLabel("kaggle_create_and_run_notebook")).toBe("Starting a notebook");
    expect(toolLabel("kaggle_list_and_download_outputs")).toBe("Fetching outputs");
    expect(toolLabel("something_else")).toBe("something_else");
  });
});

describe("credential safety in a turn", () => {
  it("keeps the key out of the text, the cards, and the tool messages", async () => {
    const seen: ChatRequestMessage[][] = [];
    const { runtime: fake } = runtime({
      async snapshot() {
        throw new Error(`request failed with token ${KEY}`);
      },
    });

    const result = await runAgentTurn({
      systemPrompt: "You are EmptyFace.",
      messages: [{ role: "user", content: "status please" }],
      runtime: fake,
      stream: scripted(
        [
          [
            {
              type: "tool_calls",
              calls: [{ id: "call_2", name: "kaggle_status", arguments: "{}" }],
            },
          ],
          [{ type: "text", text: "Kaggle could not be reached." }],
        ],
        seen,
      ),
      onText: () => undefined,
    });

    const everything = JSON.stringify({ result, seen });
    expect(everything).not.toContain(KEY);
    expect(result.events[0]?.tone).toBe("error");
  });
});
