import type { Conversation } from "./conversation";

export interface MergeResult {
  /** What the device should show, newest first. */
  merged: Conversation[];
  /** Device copies the account is missing or holds an older version of. */
  toPush: Conversation[];
}

export function isSyncable(conversation: Conversation): boolean {
  return (
    conversation.messages.length > 0 &&
    conversation.messages.every((message) => message.status !== "streaming")
  );
}

/** Newest copy of each conversation wins; a conversation still receiving a reply is never replaced or uploaded. */
export function mergeConversations(local: Conversation[], remote: Conversation[]): MergeResult {
  const remoteById = new Map(remote.map((item) => [item.id, item]));
  const merged: Conversation[] = [];
  const toPush: Conversation[] = [];

  for (const mine of local) {
    const theirs = remoteById.get(mine.id);
    remoteById.delete(mine.id);
    const streaming = mine.messages.some((message) => message.status === "streaming");
    if (theirs && !streaming && theirs.updatedAt > mine.updatedAt) {
      // Projects are this device's filing, so the newer cloud copy keeps the local folder assignment.
      merged.push(mine.projectId ? { ...theirs, projectId: mine.projectId } : theirs);
      continue;
    }
    merged.push(mine);
    if (isSyncable(mine) && (!theirs || mine.updatedAt > theirs.updatedAt)) toPush.push(mine);
  }
  merged.push(...remoteById.values());
  merged.sort((a, b) => b.updatedAt - a.updatedAt);
  return { merged, toPush };
}
