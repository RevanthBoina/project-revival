import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod/v4";

import { apiError, apiHandlers, apiPost } from "@/lib/api-route";
import { KaggleCredential, KaggleJob, KaggleRunSpec } from "@/lib/api-schemas/kaggle";
import { parseNotebookRef } from "@/lib/kaggle/kaggle-contract";

// A POST, not a GET: the credential travels in the body, never in a URL that logs keep.
export const Route = createFileRoute("/api/public/kaggle/jobs")({
  server: {
    handlers: apiHandlers(
      apiPost({
        name: "submitKaggleJob",
        summary:
          "Pushes one notebook version to the caller's own Kaggle account and returns the run to track.",
        input: z.object({
          credential: KaggleCredential,
          // The phone generates this once per submission attempt, so a retry cannot queue a second run.
          idempotencyKey: z.string().min(8).max(64),
          run: KaggleRunSpec,
        }),
        output: z.object({ job: KaggleJob, duplicate: z.boolean() }),
        handler: async ({ input, userId }) => {
          const { kaggleApiError, submitRun } = await import("@/lib/kaggle/kaggle-jobs.server");
          const notebook = parseNotebookRef(input.run.notebookRef);
          if (!notebook)
            throw apiError(400, "Use a notebook reference in the form owner/notebook-slug.");
          try {
            const result = await submitRun({
              userId,
              credential: input.credential,
              idempotencyKey: input.idempotencyKey,
              spec: {
                notebook: { owner: notebook.owner, slug: notebook.slug },
                title: input.run.title,
                code: input.run.code,
                language: input.run.language,
                kernelType: input.run.kernelType,
                accelerator: input.run.accelerator,
                internet: input.run.internet,
                sessionTimeoutSeconds: input.run.sessionTimeoutSeconds,
                datasetSources: input.run.datasetSources,
              },
            });
            return { job: result.job, duplicate: result.duplicate };
          } catch (error) {
            throw kaggleApiError(error);
          }
        },
      }),
    ),
  },
});
