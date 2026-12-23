import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod/v4";

import { apiHandlers, apiPut } from "@/lib/api-route";
import { SyncedConversation } from "@/lib/api-schemas/conversation";

export const Route = createFileRoute("/api/public/conversations/$id")({
  server: {
    handlers: apiHandlers(
      apiPut({
        name: "saveConversation",
        summary: "Stores one conversation and its messages for the signed-in user; a newer stored copy is kept.",
        input: SyncedConversation,
        output: z.object({ saved: z.boolean(), updatedAt: z.number().int() }),
        handler: async ({ input, supabase, userId }) => {
          const { data: existing, error: readError } = await supabase
            .from("conversations")
            .select("updated_at_ms")
            .eq("id", input.id)
            .maybeSingle();
          if (readError) throw readError;
          if (existing && existing.updated_at_ms > input.updatedAt) {
            return { saved: false, updatedAt: existing.updated_at_ms };
          }

          const { error: saveError } = await supabase.from("conversations").upsert(
            {
              user_id: userId,
              id: input.id,
              title: input.title,
              created_at_ms: input.createdAt,
              updated_at_ms: input.updatedAt,
            },
            { onConflict: "user_id,id" },
          );
          if (saveError) throw saveError;

          const { data: stored, error: storedError } = await supabase
            .from("messages")
            .select("id")
            .eq("conversation_id", input.id)
            .limit(5000);
          if (storedError) throw storedError;
          const keep = new Set(input.messages.map((message) => message.id));
          const stale = stored.map((row) => row.id).filter((id) => !keep.has(id));
          if (stale.length > 0) {
            const { error: removeError } = await supabase.from("messages").delete().in("id", stale);
            if (removeError) throw removeError;
          }

          if (input.messages.length > 0) {
            const { error: messageError } = await supabase.from("messages").upsert(
              input.messages.map((message, position) => ({
                user_id: userId,
                id: message.id,
                conversation_id: input.id,
                role: message.role,
                content: message.content,
                status: message.status,
                created_at_ms: message.createdAt,
                position,
              })),
              { onConflict: "user_id,id" },
            );
            if (messageError) throw messageError;
          }
          return { saved: true, updatedAt: input.updatedAt };
        },
      }),
    ),
  },
});
