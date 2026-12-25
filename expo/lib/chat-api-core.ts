export class ChatConnectionError extends Error {}

export function normalizeBaseUrl(value: string): string {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw new ChatConnectionError(
      "Enter a valid HTTPS address, such as https://service.example/v1.",
    );
  }
  if (url.protocol !== "https:" || !url.hostname) {
    throw new ChatConnectionError("Use HTTPS to protect your key and prompts while they travel.");
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new ChatConnectionError(
      "Remove any sign-in details, query, or fragment from the address.",
    );
  }
  return url.toString().replace(/\/$/, "");
}

export function friendlyStatus(status: number): string {
  if (status === 401) return "The API key was rejected. Check it with your provider.";
  if (status === 403) return "This key cannot use the selected model.";
  if (status === 408 || status === 504) return "The provider took too long to respond. Try again.";
  if (status === 413 || status === 422) return "The provider could not accept this request.";
  if (status === 429) return "The provider is busy. Try again shortly.";
  if (status === 402) return "The provider account has no available quota.";
  if (status >= 500) return "The provider is temporarily unavailable. Try again shortly.";
  return "The provider did not accept the request. Check the URL and model ID.";
}

export function decodeUtf8Chunk(
  input: Uint8Array,
  unfinished: number[],
  final: boolean,
): { text: string; unfinished: number[] } {
  const bytes = [...unfinished, ...input];
  const output: string[] = [];
  let index = 0;
  while (index < bytes.length) {
    const first = bytes[index];
    if (first === undefined) break;
    if (first < 0x80) {
      output.push(String.fromCharCode(first));
      index += 1;
      continue;
    }
    const length =
      first >= 0xc2 && first <= 0xdf
        ? 2
        : first >= 0xe0 && first <= 0xef
          ? 3
          : first >= 0xf0 && first <= 0xf4
            ? 4
            : 0;
    if (!length) {
      output.push("\uFFFD");
      index += 1;
      continue;
    }
    if (index + length > bytes.length) {
      if (!final) break;
      output.push("\uFFFD");
      index += 1;
      continue;
    }
    let point = first & (length === 2 ? 0x1f : length === 3 ? 0x0f : 0x07);
    let valid = true;
    for (let offset = 1; offset < length; offset += 1) {
      const next = bytes[index + offset];
      if (next === undefined || next < 0x80 || next > 0xbf) {
        valid = false;
        break;
      }
      point = (point << 6) | (next & 0x3f);
    }
    const minimum = length === 2 ? 0x80 : length === 3 ? 0x800 : 0x10000;
    if (!valid || point < minimum || point > 0x10ffff || (point >= 0xd800 && point <= 0xdfff)) {
      output.push("\uFFFD");
      index += 1;
      continue;
    }
    output.push(String.fromCodePoint(point));
    index += length;
  }
  return { text: output.join(""), unfinished: bytes.slice(index) };
}
// ---------------------------------------------------------------------------------------------------------------
// Tool calling
//
// The chat provider is whatever OpenAI-compatible endpoint the person configured, so the app does the tool loop
// itself: it declares the tools it can run, reads the calls the model streams back, runs them locally, and sends
// the results in a second request. Nothing here reaches the network.
// ---------------------------------------------------------------------------------------------------------------

/** One function the model may call, in the shape an OpenAI-compatible endpoint expects. */
export interface ToolSpec {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

/** A finished call from the model: the id it wants echoed back, and the raw JSON text it produced. */
export interface ToolCall {
  id: string;
  name: string;
  arguments: string;
}

export type ChatStreamEvent =
  | { type: "text"; text: string }
  | { type: "tool_calls"; calls: ToolCall[] }
  /** Something the app needs to say about the provider itself, such as missing tool support. */
  | { type: "notice"; text: string };

export interface ChatRequestMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  /** Set on an assistant message that asked for tools. */
  tool_calls?: Array<{
    id: string;
    type: "function";
    function: { name: string; arguments: string };
  }>;
  /** Set on the message that carries a tool's result. */
  tool_call_id?: string;
}

/** What the model has streamed so far for one call; providers split it across many chunks by index. */
export interface PartialToolCall {
  id?: string;
  name?: string;
  arguments?: string;
}

function asToolDelta(
  value: unknown,
): { index: number; id?: string; name?: string; arguments?: string } | null {
  if (!value || typeof value !== "object") return null;
  const delta = value as { index?: unknown; id?: unknown; function?: unknown };
  if (typeof delta.index !== "number" || !Number.isFinite(delta.index) || delta.index < 0)
    return null;
  const fn = (delta.function ?? null) as { name?: unknown; arguments?: unknown } | null;
  const call: { index: number; id?: string; name?: string; arguments?: string } = {
    index: Math.trunc(delta.index),
  };
  if (typeof delta.id === "string" && delta.id) call.id = delta.id;
  if (fn && typeof fn.name === "string" && fn.name) call.name = fn.name;
  if (fn && typeof fn.arguments === "string") call.arguments = fn.arguments;
  return call;
}

/** Folds one streamed `tool_calls` delta into the calls being built; unknown shapes are ignored. */
export function mergeToolCallDelta(partials: Map<number, PartialToolCall>, delta: unknown): void {
  const call = asToolDelta(delta);
  if (!call) return;
  const current = partials.get(call.index) ?? {};
  partials.set(call.index, {
    ...(call.id ? { id: call.id } : current.id ? { id: current.id } : {}),
    ...(call.name ? { name: call.name } : current.name ? { name: current.name } : {}),
    arguments: `${current.arguments ?? ""}${call.arguments ?? ""}`,
  });
}

/** The calls a round finished with, in the order the model asked for them. */
export function finishedToolCalls(partials: Map<number, PartialToolCall>): ToolCall[] {
  const calls: ToolCall[] = [];
  for (const [index, call] of [...partials.entries()].sort((left, right) => left[0] - right[0])) {
    const name = call.name?.trim();
    if (!name) continue;
    calls.push({
      id: call.id?.trim() || `call_${index}`,
      name,
      arguments: call.arguments?.trim() || "{}",
    });
  }
  return calls;
}

/** Providers announce a missing `tools` field this way; the app then answers without Kaggle commands. */
export function looksLikeToolsUnsupported(status: number): boolean {
  return status === 400 || status === 404 || status === 405 || status === 422 || status === 501;
}
