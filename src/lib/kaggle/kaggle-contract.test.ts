import { describe, expect, it } from "vitest";

import {
  errorDetail,
  failureMessageOf,
  isActiveStatus,
  isFinishedStatus,
  isKaggleErrorEnvelope,
  isOwnedBy,
  jobIdFor,
  normalizeStatus,
  notebookUrlFor,
  parseNotebookRef,
  tailOf,
  versionLabelOf,
  versionNumberFromLabel,
} from "./kaggle-contract";

describe("Kaggle status names", () => {
  it("reads the enum names Kaggle sends today", () => {
    expect(normalizeStatus("QUEUED")).toBe("queued");
    expect(normalizeStatus("CANCEL_REQUESTED")).toBe("cancelRequested");
    expect(normalizeStatus("CANCEL_ACKNOWLEDGED")).toBe("cancelAcknowledged");
    expect(normalizeStatus("NEW_SCRIPT")).toBe("newScript");
  });

  it("reads the older camel case spelling too", () => {
    expect(normalizeStatus("cancelRequested")).toBe("cancelRequested");
    expect(normalizeStatus("running")).toBe("running");
  });

  it("treats an unknown state as unknown instead of guessing", () => {
    expect(normalizeStatus("SOMETHING_NEW")).toBe("unknown");
    expect(normalizeStatus(undefined)).toBe("unknown");
    expect(normalizeStatus(3)).toBe("unknown");
  });

  it("polls only runs Kaggle can still change", () => {
    expect(isActiveStatus("queued")).toBe(true);
    expect(isActiveStatus("running")).toBe(true);
    expect(isActiveStatus("cancelRequested")).toBe(true);
    // A saved version that never ran will not move on its own.
    expect(isActiveStatus("newScript")).toBe(false);
    expect(isActiveStatus("complete")).toBe(false);
    expect(isFinishedStatus("complete")).toBe(true);
    expect(isFinishedStatus("error")).toBe(true);
    expect(isFinishedStatus("running")).toBe(false);
  });
});

describe("notebook references", () => {
  it("lowercases an owner and slug into one reference", () => {
    expect(parseNotebookRef(" Revanth/My-Notebook ")).toEqual({
      owner: "revanth",
      slug: "my-notebook",
      ref: "revanth/my-notebook",
    });
  });

  it("rejects text that is not a reference", () => {
    expect(parseNotebookRef("my-notebook")).toBeNull();
    expect(parseNotebookRef("a/b/c")).toBeNull();
    expect(parseNotebookRef("/b")).toBeNull();
  });

  it("matches an owner to the connected account case-insensitively", () => {
    expect(isOwnedBy("revanth", "Revanth")).toBe(true);
    expect(isOwnedBy("revanth", "someone-else")).toBe(false);
  });

  it("builds the notebook page and a stable job id", () => {
    expect(notebookUrlFor("revanth/my-notebook")).toBe(
      "https://www.kaggle.com/code/revanth/my-notebook",
    );
    expect(notebookUrlFor("nonsense")).toBe("https://www.kaggle.com/code");
    expect(jobIdFor("revanth/my-notebook", "v3")).toBe("revanth/my-notebook#v3");
  });
});

describe("version labels", () => {
  it("writes the label Kaggle accepts and reads numbers back", () => {
    expect(versionLabelOf(7)).toBe("v7");
    expect(versionLabelOf(0)).toBe("v1");
    expect(versionNumberFromLabel("v7")).toBe(7);
    expect(versionNumberFromLabel("7")).toBeNull();
    expect(versionNumberFromLabel("v0")).toBeNull();
  });
});

describe("text handed to the app", () => {
  it("keeps the end of a long log", () => {
    const tail = tailOf("abcdefghij", 4);
    expect(tail).toEqual({ text: "ghij", truncated: true });
    expect(tailOf("abc", 4)).toEqual({ text: "abc", truncated: false });
  });

  it("shortens a failure message Kaggle wrote", () => {
    expect(failureMessageOf("  out of memory  ")).toBe("out of memory");
    expect(failureMessageOf("   ")).toBeNull();
    expect(failureMessageOf(undefined)).toBeNull();
    expect(failureMessageOf("x".repeat(5000))?.length).toBe(1998);
  });

  it("tells a Kaggle error apart from a proxy page", () => {
    expect(isKaggleErrorEnvelope({ code: 404, message: "NotFound" })).toBe(true);
    expect(isKaggleErrorEnvelope({ error: "nope" })).toBe(false);
    expect(isKaggleErrorEnvelope("<html>")).toBe(false);
  });

  it("never passes a secret through in an error", () => {
    const detail = errorDetail(
      { code: 403, message: "key ABCDEF123456 is not allowed" },
      "ABCDEF123456",
    );
    expect(detail).toBe("key [redacted] is not allowed");
    expect(errorDetail({ code: 403, message: "denied" })).toBe("denied");
    expect(errorDetail("<html>", "x")).toBeNull();
  });
});
