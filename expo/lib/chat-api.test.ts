import { describe, expect, it } from "bun:test";

import { decodeUtf8Chunk, normalizeBaseUrl } from "./chat-api-core";
import { titleForPrompt } from "./conversation";

describe("provider address validation", () => {
  it("keeps an HTTPS API base path and removes its trailing slash", () => {
    expect(normalizeBaseUrl("https://api.example.test/v1/")).toBe("https://api.example.test/v1");
  });

  it.each([
    "http://api.example.test/v1",
    "https://user:pass@api.example.test/v1",
    "https://api.example.test/v1?token=hidden",
    "https://api.example.test/v1#part",
  ])("rejects unsafe base addresses: %s", (address) => {
    expect(() => normalizeBaseUrl(address)).toThrow();
  });
});

describe("conversation titles", () => {
  it("uses the first prompt as a compact title", () => {
    expect(titleForPrompt("  What   is local-first AI?  ")).toBe("What is local-first AI?");
    expect(titleForPrompt("a".repeat(50))).toBe(`${"a".repeat(39)}…`);
  });
});

describe("stream text decoding", () => {
  it("keeps multi-byte characters intact when a network chunk splits them", () => {
    const bytes = new TextEncoder().encode("café");
    const first = decodeUtf8Chunk(bytes.slice(0, 4), [], false);
    const second = decodeUtf8Chunk(bytes.slice(4), first.unfinished, true);
    expect(first.text + second.text).toBe("café");
  });
});