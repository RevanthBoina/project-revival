import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod/v4";

import { apiDelete, apiHandlers } from "@/lib/api-route";

export const Route = createFileRoute("/api/public/account")({
  server: {
    handlers: apiHandlers(
      apiDelete({
        name: "deleteAccount",
        summary: "Deletes the signed-in user's synced conversations and then their account.",
        output: z.object({ deleted: z.boolean() }),
        handler: async ({ supabase, userId }) => {
          // Messages go with their conversation (cascade).
          const { error } = await supabase.from("conversations").delete().eq("user_id", userId);
          if (error) throw error;
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          const { error: accountError } = await supabaseAdmin.auth.admin.deleteUser(userId);
          if (accountError) throw accountError;
          return { deleted: true };
        },
      }),
    ),
  },
});
