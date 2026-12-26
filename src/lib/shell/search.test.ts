import { describe, expect, it } from "vitest";

import type { Conversation } from "../../../expo/lib/conversation";
import type { KaggleJob, SavedArtifact } from "../../../expo/lib/kaggle";
import { countFor, hitsIn, searchAll, snippetAround } from "../../../expo/lib/search";

const conversation = (
  id: string,
  title: string,
  body: string,
  updatedAt: number,
): Conversation => ({
  id,
  title,
  createdAt: 1,
  updatedAt,
  messages: [{ id: `${id}-m`, role: "user", content: body, status: "complete", createdAt: 1 }],
});

const job = (jobId: string, title: string, submittedAt: number): KaggleJob => ({
  jobId,
  username: "someone",
  notebookRef: "someone/flux-run",
  notebookUrl: "https://www.kaggle.com/code/someone/flux-run",
  title,
  versionLabel: "v1",
  versionNumber: 1,
  status: "complete",
  failureMessage: null,
  submittedAt,
  completedAt: submittedAt + 10,
  sessionId: null,
  lastCheckedAt: submittedAt,
});

const artifact = (id: string, name: string, savedAt: number): SavedArtifact => ({
  id,
  jobId: "job-1",
  notebookRef: "someone/flux-run",
  versionLabel: "v1",
  name,
  uri: `file:///saved/${name}`,
  bytes: 1024,
  savedAt,
});

const input = {
  conversations: [
    conversation("c1", "Neon rooftop", "a wide shot of a neon rooftop at night", 30),
    conversation("c2", "Budget notes", "the pipeline breakeven is next quarter", 20),
  ],
  jobs: [job("j1", "Neon test run", 10), job("j2", "Other run", 5)],
  artifacts: [artifact("a1", "neon-frame.png", 8), artifact("a2", "notes.txt", 4)],
};

describe("searching this device", () => {
  it("returns nothing for an empty or blank query", () => {
    expect(searchAll(input, "")).toEqual([]);
    expect(searchAll(input, "   ")).toEqual([]);
  });

  it("finds a chat by its title and another by a word inside it", () => {
    const titles = searchAll(input, "neon").map((hit) => hit.title);
    expect(titles).toContain("Neon rooftop");
    expect(titles).toContain("Neon test run");
    expect(titles).toContain("neon-frame.png");
  });

  it("matches text inside a message, with a snippet around it", () => {
    const hit = searchAll(input, "breakeven").find((item) => item.category === "chats");
    expect(hit?.title).toBe("Budget notes");
    expect(hit?.snippet).toContain("breakeven");
  });

  it("targets what a hit opens", () => {
    const hits = searchAll(input, "neon");
    expect(hits.find((hit) => hit.category === "tasks")?.target).toEqual({
      type: "tasks",
      id: "j1",
    });
    expect(hits.find((hit) => hit.category === "files")?.target.type).toBe("files");
  });

  it("searches the preset catalogue too", () => {
    const hits = searchAll(input, "wan");
    expect(hits.map((hit) => hit.category)).toEqual(["models"]);
  });

  it("filters and counts by category", () => {
    const hits = searchAll(input, "neon");
    const files = hitsIn(hits, "files");
    expect(files).toHaveLength(1);
    expect(countFor(hits, "files")).toBe(1);
    expect(hitsIn(hits, "all")).toBe(hits);
  });
});

describe("snippets", () => {
  it("returns null when the text does not match", () => {
    expect(snippetAround("nothing here", "neon")).toBeNull();
  });

  it("collapses newlines and marks text it cut", () => {
    const text = `${"a".repeat(60)} neon ${"b".repeat(60)}`;
    const snippet = snippetAround(text, "neon");
    expect(snippet?.includes("\n")).toBe(false);
    expect(snippet?.startsWith("…")).toBe(true);
    expect(snippet?.endsWith("…")).toBe(true);
  });
});
