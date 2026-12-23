import type { ChatMessage } from "./conversation";
import { fetch as expoFetch } from "expo/fetch";
import { ChatConnectionError, decodeUtf8Chunk, friendlyStatus, normalizeBaseUrl } from "./chat-api-core";

export * from "./chat-api-core";

export async function* streamCompletion(options: {
  baseUrl: string;
  modelId: string;
  apiKey: string;
  messages: Array<Pick<ChatMessage, "role" | "content">>;
}): AsyncGenerator<string> {
  const baseUrl = normalizeBaseUrl(options.baseUrl);
  if (!options.modelId.trim() || !options.apiKey.trim()) {
    throw new ChatConnectionError("Add a model ID and API key in Profile before sending a prompt.");
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 90_000);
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
        body: JSON.stringify({
          model: options.modelId.trim(),
          messages: options.messages,
          stream: true,
          store: false,
        }),
        signal: controller.signal,
      });
    } catch {
      throw new ChatConnectionError("Could not reach that service. Check the address and network connection.");
    }

    if (!response.ok) throw new ChatConnectionError(friendlyStatus(response.status));
    const body = response.body;
    if (!body) throw new ChatConnectionError("This endpoint did not provide a streaming text response.");
    const reader = body.getReader();
    let remainder = "";
    let unfinished: number[] = [];
    let receivedDone = false;

    while (true) {
      let result: Awaited<ReturnType<typeof reader.read>>;
      try {
        result = await reader.read();
      } catch {
        if (controller.signal.aborted) throw new ChatConnectionError("The provider took too long to respond. Try again.");
        throw new ChatConnectionError("The reply stream ended unexpectedly. Try again.");
      }
      const decoded = decodeUtf8Chunk(result.value ?? new Uint8Array(), unfinished, result.done);
      unfinished = decoded.unfinished;
      remainder += decoded.text;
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
        let payload: { choices?: Array<{ delta?: { content?: unknown } }> };
        try {
          payload = JSON.parse(data) as { choices?: Array<{ delta?: { content?: unknown } }> };
        } catch {
          throw new ChatConnectionError("The provider sent an unreadable streaming response.");
        }
        const content = payload.choices?.[0]?.delta?.content;
        if (typeof content === "string" && content) yield content;
      }
      if (receivedDone || result.done) break;
    }
    if (!receivedDone) throw new ChatConnectionError("The reply stream ended before the provider finished.");
  } finally {
    clearTimeout(timeout);
  }
}

export async function verifyProvider(options: { baseUrl: string; modelId: string; apiKey: string }): Promise<void> {
  let receivedText = false;
  for await (const part of streamCompletion({
    ...options,
    messages: [{ role: "user", content: "Reply with exactly: OK." }],
  })) {
    if (part.trim()) receivedText = true;
  }
  if (!receivedText) throw new ChatConnectionError("The model did not return a text reply.");
}