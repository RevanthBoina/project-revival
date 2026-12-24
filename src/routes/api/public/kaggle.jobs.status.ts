import { createFileRoute } from "@tanstack/react-router";
import { apiHandlers, apiPost } from "@/lib/api-route";
import { KaggleJobTarget, KaggleStatusReport } from "@/lib/api-schemas/kaggle";
import { jobIdFor } from "@/lib/kaggle/kaggle-contract";

// Polled by the app, so the credential stays out of the URL: a GET would put it in every access log.
export const Route = createFileRoute("/api/public/kaggle/jobs/status")({
  server: {
    handlers: apiHandlers(
      apiPost({
        name: "getKaggleJobStatus",
        summary:
          "Current Kaggle status of one run of the caller's own notebook, pinned to its version.",
        input: KaggleJobTarget,
        output: KaggleStatusReport,
        handler: async ({ input }) => {
          const { readRunStatus, kaggleApiError } = await import("@/lib/kaggle/kaggle-jobs.server");
          try {
            const report = await readRunStatus(
              input.credential,
              input.notebookRef,
              input.versionLabel,
            );
            return {
              jobId: jobIdFor(input.notebookRef.toLowerCase(), input.versionLabel),
              versionLabel: input.versionLabel,
              status: report.status,
              failureMessage: report.failureMessage,
              sessionId: report.sessionId,
              checkedAt: report.checkedAt,
            };
          } catch (error) {
            throw kaggleApiError(error);
          }
        },
      }),
    ),
  },
});
