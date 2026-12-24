import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod/v4";

import { apiHandlers, apiPost } from "@/lib/api-route";
import { KaggleCancelRequest, KaggleJobStatus } from "@/lib/api-schemas/kaggle";

// Kaggle's kernel service can stop a session only by its numeric session id, and its public responses do not
// reliably expose one. This operation therefore cancels only when the app recorded an id; otherwise it says so,
// rather than deleting the notebook or pushing a version and calling that a cancellation.
export const Route = createFileRoute("/api/public/kaggle/jobs/cancel")({
  server: {
    handlers: apiHandlers(
      apiPost({
        name: "cancelKaggleJob",
        summary:
          "Asks Kaggle to stop a running session when its session id is known; reports when Kaggle cannot.",
        input: KaggleCancelRequest,
        output: z.object({
          cancelled: z.boolean(),
          status: KaggleJobStatus,
          message: z.string().max(600),
        }),
        handler: async ({ input }) => {
          const { requestRunCancel, kaggleApiError } =
            await import("@/lib/kaggle/kaggle-jobs.server");
          try {
            return await requestRunCancel(
              input.credential,
              input.notebookRef,
              input.versionLabel,
              input.sessionId,
            );
          } catch (error) {
            throw kaggleApiError(error);
          }
        },
      }),
    ),
  },
});
