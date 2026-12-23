import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod/v4";

import { apiGet, apiHandlers } from "@/lib/api-route";
import { SyncedConversation } from "@/lib/api-schemas/conversation";

const PAGE_SIZE = 25;
const MESSAGE_BATCH = 1000;

export const Route = createFileRoute("/api/public/conversations")({
  server: {
    handlers: apiHandlers(
      apiGet({
        name: "listConversations",
        summary: "One page of the signed-in user's conversations with their messages, newest first.",
        input: z.object({ offset: z.number().int().nonnegative().max(100_000).optional() }),
        output: z.object({
          conversations: z.array(SyncedConversation),
          nextOffset: z.number().int().nullable(),
        }),
        handler: async ({ input, supabase }) => {
          const offset = input.offset ?? 0;
          const { data: rows, error } = await supabase
            .from("conversations")
            .select("id, title, created_at_ms, updated_at_ms")
            .order("updated_at_ms", { ascending: false })
            .order("id", { ascending: true })
            .range(offset, offset + PAGE_SIZE - 1);
          if (error) throw error;

          const ids = rows.map((row) => row.id);
          const byConversation = new Map<string, z.input<typeof SyncedConversation>["messages"]>();
          for (let from = 0; ids.length > 0; from += MESSAGE_BATCH) {
            const { data: batch, error: messageError } = await supabase
              .from("messages")
              .select("id, conversation_id, role, content, status, created_at_ms")
              .in("conversation_id", ids)
              .order("conversation_id", { ascending: true })
              .order("position", { ascending: true })
              .order("id", { ascending: true })
              .range(from, from + MESSAGE_BATCH - 1);
            if (messageError) throw messageError;
            for (const row of batch) {
              const list = byConversation.get(row.conversation_id) ?? [];
              list.push({
                id: row.id,
                role: row.role === "user" ? "user" : "assistant",
                content: row.content,
                status: row.status === "failed" ? "failed" : "complete",
                createdAt: row.created_at_ms,
              });
              byConversation.set(row.conversation_id, list);
            }
            if (batch.length < MESSAGE_BATCH) break;
          }

          return {
            conversations: rows.map((row) => ({
              id: row.id,
              title: row.title,
              createdAt: row.created_at_ms,
              updatedAt: row.updated_at_ms,
              messages: byConversation.get(row.id) ?? [],
            })),
            nextOffset: rows.length === PAGE_SIZE ? offset + rows.length : null,
          };
        },
      }),
    ),
  },
});
