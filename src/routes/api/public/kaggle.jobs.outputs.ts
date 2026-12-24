import { createFileRoute } from "@tanstack/react-router";

import { apiHandlers, apiPost } from "@/lib/api-route";
import { KaggleJobTarget, KaggleOutputs } from "@/lib/api-schemas/kaggle";
import { jobIdFor } from "@/lib/kaggle/kaggle-contract";

// The URLs in the answer are Kaggle's own short-lived signed links, so the phone downloads straight from
// Kaggle right after asking for them; nothing large passes through this server.
export const Route = createFileRoute("/api/public/kaggle/jobs/outputs")({
  server: {
    handlers: apiHandlers(
      apiPost({
        name: "getKaggleJobOutputs",
        summary:
          "Files one run produced, with Kaggle's short-lived download links, plus its persisted log.",
        input: KaggleJobTarget,
        output: KaggleOutputs,
        handler: async ({ input }) => {
          const { readRunOutputs, kaggleApiError } =
            await import("@/lib/kaggle/kaggle-jobs.server");
          try {
            const outputs = await readRunOutputs(
              input.credential,
              input.notebookRef,
              input.versionLabel,
            );
            return {
              jobId: jobIdFor(input.notebookRef.toLowerCase(), input.versionLabel),
              versionLabel: input.versionLabel,
              files: outputs.files,
              log: outputs.log,
              fetchedAt: outputs.fetchedAt,
            };
          } catch (error) {
            throw kaggleApiError(error);
          }
        },
      }),
    ),
  },
});
