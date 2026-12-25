// One reply, with tool rounds. The model sees the app's Kaggle commands, asks for them, and gets their results
// back before it writes its answer. Everything it needs is injected, so the loop runs the same in the app and in
// a test: a stream function, a runtime, and callbacks for the text and cards the person sees.
import type { ChatRequestMessage, ChatStreamEvent, ToolSpec } from "../chat-api-core";

import {
  KAGGLE_TOOL_SPECS,
  MAX_TOOL_ROUNDS,
  runKaggleTool,
  type AgentEvent,
  type KaggleToolRuntime,
} from "./tools";

export interface AgentTurnOptions {
  /** Identity and current Kaggle situation, already built into a system prompt. */
  systemPrompt: string;
  /** The conversation so far, oldest first. */
  messages: ChatRequestMessage[];
  runtime: KaggleToolRuntime;
  /** Streams one model reply; the app supplies the provider call, a test supplies a script. */
  stream: (request: {
    messages: ChatRequestMessage[];
    tools: ToolSpec[];
  }) => AsyncGenerator<ChatStreamEvent>;
  /** Called with the reply so far each time text arrives, so the screen can render it live. */
  onText: (text: string) => void;
  /** Called once per command the model ran, in order. */
  onEvent?: (event: AgentEvent) => void;
  /** Called just before a command runs, so the screen can show it in progress. */
  onToolStart?: (label: string) => void;
  /** Called when the provider itself has something to say, such as missing tool support. */
  onNotice?: (text: string) => void;
  maxRounds?: number;
}

export interface AgentTurnResult {
  text: string;
  events: AgentEvent[];
  /** True when the model asked for at least one command. */
  usedTools: boolean;
  /** App-side messages about the provider, e.g. that it cannot take tools. */
  notices: string[];
}

/** A short description of a finished reply for logs and cards; never includes tool arguments wholesale. */
export function toolLabel(name: string): string {
  switch (name) {
    case "kaggle_status":
      return "Checking Kaggle";
    case "kaggle_create_and_run_notebook":
      return "Starting a notebook";
    case "kaggle_get_job_status":
      return "Checking the run";
    case "kaggle_get_job_logs":
      return "Reading the log";
    case "kaggle_list_and_download_outputs":
      return "Fetching outputs";
    case "kaggle_cancel_job":
      return "Stopping the run";
    default:
      return name;
  }
}

/**
 * Streams a reply and runs whatever commands it asks for, up to `maxRounds` rounds. The final round is sent
 * without tools so the model has to answer with what it already has instead of looping forever.
 */
export async function runAgentTurn(options: AgentTurnOptions): Promise<AgentTurnResult> {
  const rounds = Math.max(1, options.maxRounds ?? MAX_TOOL_ROUNDS);
  const events: AgentEvent[] = [];
  const notices: string[] = [];
  const conversation: ChatRequestMessage[] = [
    { role: "system", content: options.systemPrompt },
    ...options.messages,
  ];
  let text = "";
  let usedTools = false;

  const emitEvent = (event: AgentEvent) => {
    events.push(event);
    options.onEvent?.(event);
  };

  for (let round = 0; round < rounds; round += 1) {
    const withTools = round < rounds - 1;
    const toolCalls: Array<{ id: string; name: string; arguments: string }> = [];
    let roundText = "";
    let notice: string | null = null;

    const stream = options.stream({
      messages: conversation,
      tools: withTools ? KAGGLE_TOOL_SPECS : [],
    });

    for await (const event of stream) {
      if (event.type === "text") {
        roundText += event.text;
        text += event.text;
        options.onText(text);
        continue;
      }
      if (event.type === "tool_calls") {
        toolCalls.push(...event.calls);
        continue;
      }
      notice = event.text;
      notices.push(event.text);
      options.onNotice?.(event.text);
    }

    if (toolCalls.length === 0) return { text, events, usedTools, notices };
    usedTools = true;

    conversation.push({
      role: "assistant",
      content: roundText,
      tool_calls: toolCalls.map((call) => ({
        id: call.id,
        type: "function" as const,
        function: { name: call.name, arguments: call.arguments },
      })),
    });

    for (const call of toolCalls) {
      options.onToolStart?.(toolLabel(call.name));
      const outcome = await runKaggleTool(call.name, call.arguments, options.runtime);
      emitEvent(outcome.event);
      conversation.push({
        role: "tool",
        tool_call_id: call.id,
        content: outcome.content,
      });
    }

    if (notice) break;
  }

  return { text, events, usedTools, notices };
}
