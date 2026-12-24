import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod/v4";

import { apiDelete, apiPost, apiHandlers } from "@/lib/api-route";
import { KaggleCredential } from "@/lib/api-schemas/kaggle";

// Connect and disconnect for a user's own Kaggle account.
//
// The API key is checked against Kaggle here and returned nowhere: the phone keeps it in its secure store and
// sends it with each Kaggle call, so the backend holds no Kaggle credential at rest.
export const Route = createFileRoute("/api/public/kaggle")({
  server: {
    handlers: apiHandlers(
      apiPost({
        name: "connectKaggleAccount",
        summary:
          "Checks a pasted Kaggle API key with a real Kaggle request and reports the account it belongs to.",
        input: z.object({ credential: KaggleCredential }),
        output: z.object({
          username: z.string().min(1).max(64),
          hasNotebooks: z.boolean(),
          checkedAt: z.number().int().nonnegative(),
        }),
        handler: async ({ input }) => {
          const { verifyKaggleCredentials } = await import("@/lib/kaggle/kaggle-client.server");
          const { kaggleApiError } = await import("@/lib/kaggle/kaggle-jobs.server");
          try {
            const account = await verifyKaggleCredentials(input.credential);
            return {
              username: account.username,
              hasNotebooks: account.hasNotebooks,
              checkedAt: Date.now(),
            };
          } catch (error) {
            throw kaggleApiError(error);
          }
        },
      }),
      apiDelete({
        name: "disconnectKaggleAccount",
        summary:
          "Drops the server's short-lived copies of this user's submissions; the phone deletes the key itself.",
        output: z.object({ disconnected: z.boolean() }),
        handler: async ({ userId }) => {
          const { forgetSubmissions } = await import("@/lib/kaggle/kaggle-jobs.server");
          forgetSubmissions(userId);
          return { disconnected: true };
        },
      }),
    ),
  },
});
