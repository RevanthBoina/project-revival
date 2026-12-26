import { describe, expect, it } from "bun:test";

import type { ChatMessage, Conversation } from "./conversation";
import { mergeConversations } from "./sync-merge";

const message = (id: string, status: ChatMessage["status"] = "complete"): ChatMessage => ({
  id,
  role: "user",
  content: id,
  status,
  createdAt: 1,
});
const chat = (
  id: string,
  updatedAt: number,
  messages: ChatMessage[] = [message(`${id}-m`)],
): Conversation => ({
  id,
  title: id,
  createdAt: 1,
  updatedAt,
  messages,
});

describe("merging device chats with the account", () => {
  it("keeps the newer copy of a chat that exists in both places", () => {
    const { merged, toPush } = mergeConversations(
      [chat("a", 10), chat("b", 30)],
      [chat("a", 20), chat("b", 5)],
    );
    expect(merged.map((item) => [item.id, item.updatedAt])).toEqual([
      ["b", 30],
      ["a", 20],
    ]);
    expect(toPush.map((item) => item.id)).toEqual(["b"]);
  });

  it("uploads chats only the device has and brings down chats only the account has", () => {
    const { merged, toPush } = mergeConversations([chat("local", 5)], [chat("cloud", 9)]);
    expect(merged.map((item) => item.id)).toEqual(["cloud", "local"]);
    expect(toPush.map((item) => item.id)).toEqual(["local"]);
  });

  it("never replaces or uploads a chat that is still receiving a reply", () => {
    const live = chat("a", 1, [message("q"), message("r", "streaming")]);
    const { merged, toPush } = mergeConversations([live], [chat("a", 99)]);
    expect(merged[0]).toBe(live);
    expect(toPush).toEqual([]);
  });

  it("keeps this device's project filing when the account's copy of a chat is newer", () => {
    const filed = { ...chat("a", 10), projectId: "p1" };
    const { merged } = mergeConversations([filed], [chat("a", 20)]);
    expect(merged[0]?.updatedAt).toBe(20);
    expect(merged[0]?.projectId).toBe("p1");
  });

  it("does not upload empty chats", () => {
    expect(mergeConversations([chat("empty", 3, [])], []).toPush).toEqual([]);
  });
});
