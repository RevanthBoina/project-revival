import { z } from "zod/v4";

// Message and conversation shapes the phone syncs. Times are epoch milliseconds set by the device.
export const SyncedMessage = z.object({
  id: z.string().min(1).max(64),
  role: z.enum(["user", "assistant"]),
  content: z.string().max(200_000),
  status: z.enum(["complete", "failed"]),
  createdAt: z.number().int().nonnegative(),
});

export const SyncedConversation = z.object({
  id: z.string().min(1).max(64),
  title: z.string().max(200),
  createdAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative(),
  messages: z.array(SyncedMessage).max(2000),
});
