import { listConversations, saveConversation } from "./api.gen";
import type { Conversation } from "./conversation";

/** Every conversation stored in the signed-in person's account. */
export async function fetchAccountConversations(): Promise<Conversation[]> {
  const all: Conversation[] = [];
  let offset: number | null = 0;
  while (offset !== null) {
    const page = await listConversations({ offset });
    for (const item of page.conversations) {
      all.push({
        id: item.id,
        title: item.title,
        createdAt: item.createdAt,
        updatedAt: item.updatedAt,
        messages: item.messages.map((message) => ({
          id: message.id,
          // A value from a newer backend than this build reads as an assistant reply that finished.
          role: message.role === "user" ? "user" : "assistant",
          content: message.content,
          status: message.status === "failed" ? "failed" : "complete",
          createdAt: message.createdAt,
        })),
      });
    }
    offset = page.conversations.length > 0 ? page.nextOffset : null;
  }
  return all;
}

export async function uploadConversation(conversation: Conversation): Promise<void> {
  await saveConversation({
    id: conversation.id,
    title: conversation.title.slice(0, 200),
    createdAt: conversation.createdAt,
    updatedAt: conversation.updatedAt,
    messages: conversation.messages.slice(-2000).map((message) => ({
      id: message.id,
      role: message.role,
      content: message.content,
      status: message.status === "complete" ? "complete" : "failed",
      createdAt: message.createdAt,
    })),
  });
}
