import { createFileRoute } from "@tanstack/react-router";

import { apiHandlers, apiPost } from "@/lib/api-route";
import { KaggleJobTarget, KaggleLogs } from "@/lib/api-schemas/kaggle";
import { jobIdFor } from "@/lib/kaggle/kaggle-contract";

export const Route = createFileRoute("/api/public/kaggle/jobs/logs")({
  server: {
    handlers: apiHandlers(
      apiPost({
        name: "getKaggleJobLogs",
        summary:
          "Execution log of one run of the caller's own notebook, live while it runs and after it ends.",
        input: KaggleJobTarget,
        output: KaggleLogs,
        handler: async ({ input }) => {
          const { readRunLogs, kaggleApiError } = await import("@/lib/kaggle/kaggle-jobs.server");
          try {
            const logs = await readRunLogs(input.credential, input.notebookRef, input.versionLabel);
            return {
              jobId: jobIdFor(input.notebookRef.toLowerCase(), input.versionLabel),
              versionLabel: input.versionLabel,
              log: logs.log,
              truncated: logs.truncated,
              fetchedAt: logs.fetchedAt,
            };
          } catch (error) {
            throw kaggleApiError(error);
          }
        },
      }),
    ),
  },
});
