import { describe, expect, test } from "bun:test";

import { isKaggleRunConfig, normalizeDatasetRef } from "./kaggle";

describe("dataset references", () => {
  test("accepts owner/slug and lowercases it", () => {
    expect(normalizeDatasetRef(" Zynicide/Wine-Reviews ")).toBe("zynicide/wine-reviews");
  });
  test("accepts a pasted Kaggle dataset link", () => {
    expect(normalizeDatasetRef("https://www.kaggle.com/datasets/zynicide/wine-reviews/?select=a.csv")).toBe(
      "zynicide/wine-reviews",
    );
  });
  test("refuses text that is not a dataset", () => {
    expect(normalizeDatasetRef("wine reviews")).toBeNull();
    expect(normalizeDatasetRef("")).toBeNull();
  });
});

describe("saved last run", () => {
  test("is dropped when a field is missing", () => {
    expect(isKaggleRunConfig({ notebookRef: "a/b", title: "Run" })).toBe(false);
  });
});
