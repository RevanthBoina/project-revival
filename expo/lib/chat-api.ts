import { fetch as expoFetch } from "expo/fetch";
import {
  ChatConnectionError,
  decodeUtf8Chunk,
  finishedToolCalls,
  friendlyStatus,
  looksLikeToolsUnsupported,
  mergeToolCallDelta,
  normalizeBaseUrl,
  type ChatRequestMessage,
  type ChatStreamEvent,
  type PartialToolCall,
  type ToolSpec,
} from "./chat-api-core";

export * from "./chat-api-core";

const REPLY_TIMEOUT_MS = 90_000;

interface CompletionRequest {
  baseUrl: string;
  modelId: string;
  apiKey: string;
  messages: ChatRequestMessage[];
  /** Functions the app can run for the model; omitted when the provider cannot take them. */
  tools?: ToolSpec[];
}

function requestBody(options: CompletionRequest, withTools: boolean): Record<string, unknown> {
  return {
    model: options.modelId.trim(),
    messages: options.messages,
    stream: true,
    store: false,
    ...(withTools && options.tools && options.tools.length > 0
      ? { tools: options.tools, tool_choice: "auto" }
      : {}),
  };
}

async function post(options: CompletionRequest, withTools: boolean) {
  const baseUrl = normalizeBaseUrl(options.baseUrl);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REPLY_TIMEOUT_MS);
  try {
    let response: Awaited<ReturnType<typeof expoFetch>>;
    try {
      response = await expoFetch(`${baseUrl}/chat/completions`, {
        method: "POST",
        credentials: "omit",
        redirect: "error",
        headers: {
          Authorization: `Bearer ${options.apiKey}`,
          "Content-Type": "application/json",
          Accept: "text/event-stream",
        },
        body: JSON.stringify(requestBody(options, withTools)),
        signal: controller.signal,
      });
    } catch {
      throw new ChatConnectionError(
        "Could not reach that service. Check the address and network connection.",
      );
    }
    return { response, controller, timeout };
  } catch (error) {
    clearTimeout(timeout);
    throw error;
  }
}

/** Reads a provider answer that ignored `stream: true` and replied with one JSON body. */
function wholeReply(body: string): ChatStreamEvent[] {
  let payload: {
    choices?: Array<{
      message?: { content?: unknown; tool_calls?: unknown };
      delta?: { content?: unknown; tool_calls?: unknown };
    }>;
  };
  try {
    payload = JSON.parse(body) as typeof payload;
  } catch {
    throw new ChatConnectionError("The provider sent an unreadable response.");
  }
  const choice = payload.choices?.[0];
  const message = choice?.message ?? choice?.delta ?? {};
  const events: ChatStreamEvent[] = [];
  const partials = new Map<number, PartialToolCall>();
  const toolCalls = message.tool_calls;
  if (Array.isArray(toolCalls)) {
    toolCalls.forEach((call, index) => {
      const record = (call ?? {}) as {
        id?: unknown;
        function?: { name?: unknown; arguments?: unknown };
      };
      mergeToolCallDelta(partials, {
        index,
        id: typeof record.id === "string" ? record.id : undefined,
        function: {
          name: typeof record.function?.name === "string" ? record.function.name : undefined,
          arguments:
            typeof record.function?.arguments === "string" ? record.function.arguments : undefined,
        },
      });
    });
  }
  if (typeof message.content === "string" && message.content) {
    events.push({ type: "text", text: message.content });
  }
  const calls = finishedToolCalls(partials);
  if (calls.length > 0) events.push({ type: "tool_calls", calls });
  return events;
}

/**
 * Streams one model reply. Text arrives as it is generated; a round that ends in tool calls yields them once, so
 * the caller can run the functions and ask again.
 */
export async function* streamCompletion(
  options: CompletionRequest,
): AsyncGenerator<ChatStreamEvent> {
  if (!options.modelId.trim() || !options.apiKey.trim()) {
    throw new ChatConnectionError("Add a model ID and API key in Profile before sending a prompt.");
  }

  const wantsTools = (options.tools?.length ?? 0) > 0;
  let attempt = await post(options, wantsTools);
  if (!attempt.response.ok && wantsTools && looksLikeToolsUnsupported(attempt.response.status)) {
    // The provider does not know `tools`; answer the same prompt without them rather than failing the turn.
    clearTimeout(attempt.timeout);
    yield {
      type: "notice",
      text: "This model does not accept tools, so Kaggle actions are unavailable in this reply.",
    };
    attempt = await post(options, false);
  }

  const { response, controller, timeout } = attempt;
  try {
    if (!response.ok) throw new ChatConnectionError(friendlyStatus(response.status));
    const body = response.body;
    if (!body)
      throw new ChatConnectionError("This endpoint did not provide a streaming text response.");

    const contentType = response.headers.get("content-type") ?? "";
    const reader = body.getReader();
    let remainder = "";
    let unfinished: number[] = [];
    let receivedDone = false;
    let receivedAnything = false;
    let raw = "";
    const partials = new Map<number, PartialToolCall>();

    while (true) {
      let result: Awaited<ReturnType<typeof reader.read>>;
      try {
        result = await reader.read();
      } catch {
        if (controller.signal.aborted)
          throw new ChatConnectionError("The provider took too long to respond. Try again.");
        throw new ChatConnectionError("The reply stream ended unexpectedly. Try again.");
      }
      const decoded = decodeUtf8Chunk(result.value ?? new Uint8Array(), unfinished, result.done);
      unfinished = decoded.unfinished;
      remainder += decoded.text;
      raw += decoded.text;
      const lines = remainder.split(/\r?\n/);
      remainder = lines.pop() ?? "";
      if (result.done && remainder) {
        lines.push(remainder);
        remainder = "";
      }

      for (const line of lines) {
        if (!line.startsWith("data:")) continue;
        const data = line.slice(5).trimStart();
        if (data === "[DONE]") {
          receivedDone = true;
          break;
        }
        let payload: {
          choices?: Array<{ delta?: { content?: unknown; tool_calls?: unknown } }>;
        };
        try {
          payload = JSON.parse(data) as typeof payload;
        } catch {
          throw new ChatConnectionError("The provider sent an unreadable streaming response.");
        }
        const delta = payload.choices?.[0]?.delta;
        const content = delta?.content;
        if (typeof content === "string" && content) {
          receivedAnything = true;
          yield { type: "text", text: content };
        }
        if (Array.isArray(delta?.tool_calls)) {
          receivedAnything = true;
          for (const call of delta.tool_calls) mergeToolCallDelta(partials, call);
        }
      }
      if (receivedDone || result.done) break;
    }

    if (!receivedAnything && contentType.includes("application/json")) {
      // Some endpoints answer with one JSON body even when asked to stream.
      for (const event of wholeReply(raw)) yield event;
      return;
    }
    if (!receivedDone && !receivedAnything) {
      throw new ChatConnectionError("The reply stream ended before the provider finished.");
    }
    const calls = finishedToolCalls(partials);
    if (calls.length > 0) yield { type: "tool_calls", calls };
  } finally {
    clearTimeout(timeout);
  }
}

export async function verifyProvider(options: {
  baseUrl: string;
  modelId: string;
  apiKey: string;
}): Promise<void> {
  let receivedText = false;
  for await (const part of streamCompletion({
    ...options,
    messages: [{ role: "user", content: "Reply with exactly: OK." }],
  })) {
    if (part.type === "text" && part.text.trim()) receivedText = true;
  }
  if (!receivedText) throw new ChatConnectionError("The model did not return a text reply.");
}
