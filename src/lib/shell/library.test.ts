import { describe, expect, it } from "vitest";

import {
  artifactsIn,
  availableFilters,
  extensionOf,
  fileKind,
  librarySummary,
} from "../../../expo/lib/library";
import type { SavedArtifact } from "../../../expo/lib/kaggle";

const artifact = (name: string, savedAt: number): SavedArtifact => ({
  id: name,
  jobId: "job-1",
  notebookRef: "someone/run",
  versionLabel: "v1",
  name,
  uri: `file:///saved/${name}`,
  bytes: 1024,
  savedAt,
});

const saved = [
  artifact("frame.png", 30),
  artifact("clip.mp4", 20),
  artifact("metrics.csv", 10),
  artifact("notes.txt", 5),
  artifact("weights.safetensors", 1),
  artifact("README", 0),
];

describe("what a file name says it is", () => {
  it("reads the extension, case and all", () => {
    expect(extensionOf("Shot.PNG")).toBe("png");
    expect(fileKind("Shot.PNG")).toBe("image");
    expect(fileKind("clip.webm")).toBe("video");
    expect(fileKind("metrics.csv")).toBe("data");
    expect(fileKind("weights.safetensors")).toBe("data");
  });

  it("treats an unknown or missing extension as a document", () => {
    expect(fileKind("README")).toBe("doc");
    expect(fileKind("trailing.")).toBe("doc");
  });
});

describe("filtering the Library", () => {
  it("returns everything, newest first, under All", () => {
    expect(artifactsIn(saved, "all").map((item) => item.name)).toEqual([
      "frame.png",
      "clip.mp4",
      "metrics.csv",
      "notes.txt",
      "weights.safetensors",
      "README",
    ]);
  });

  it("keeps only what a filter names", () => {
    expect(artifactsIn(saved, "images").map((item) => item.name)).toEqual(["frame.png"]);
    expect(artifactsIn(saved, "videos").map((item) => item.name)).toEqual(["clip.mp4"]);
    expect(artifactsIn(saved, "data").map((item) => item.name)).toEqual([
      "metrics.csv",
      "weights.safetensors",
    ]);
    expect(artifactsIn(saved, "docs").map((item) => item.name)).toEqual(["notes.txt", "README"]);
  });

  it("offers only filters with something behind them", () => {
    expect(availableFilters(saved)).toEqual(["all", "images", "videos", "data", "docs"]);
    expect(availableFilters([artifact("notes.txt", 1)])).toEqual(["all", "docs"]);
    expect(availableFilters([])).toEqual(["all"]);
  });
});

describe("summarising the Library", () => {
  it("counts by kind, in a stable order", () => {
    expect(librarySummary(saved)).toBe("1 image · 1 video · 2 data files · 2 documents");
  });

  it("is empty when nothing is saved", () => {
    expect(librarySummary([])).toBe("");
  });

  it("uses the singular for one file", () => {
    expect(librarySummary([artifact("frame.png", 1)])).toBe("1 image");
  });
});
