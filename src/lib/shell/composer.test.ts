import { describe, expect, it } from "vitest";

import {
  DEFAULT_COMPOSER,
  describeForAgent,
  draftFor,
  modelLabel,
  sanitizeComposerSettings,
  sanitizeDrafts,
  withDraft,
} from "../../../expo/lib/composer";

describe("composer settings", () => {
  it("defaults to Chat with the provider's model", () => {
    expect(sanitizeComposerSettings(undefined)).toEqual(DEFAULT_COMPOSER);
    expect(modelLabel(DEFAULT_COMPOSER, "gpt-4o-mini")).toBe("Auto");
  });

  it("keeps a saved mode and model, dropping nonsense", () => {
    expect(
      sanitizeComposerSettings({
        mode: "image",
        modelId: " gpt-4o ",
        presetId: " flux.1-schnell ",
      }),
    ).toEqual({ mode: "image", modelId: "gpt-4o", presetId: "flux.1-schnell" });
    expect(sanitizeComposerSettings({ mode: "telepathy", modelId: "  " })).toEqual(
      DEFAULT_COMPOSER,
    );
  });

  it("says so when no provider is connected", () => {
    expect(modelLabel(DEFAULT_COMPOSER, null)).toBe("No model");
  });
});

describe("what the composer tells the agent", () => {
  it("adds nothing when the defaults are in use", () => {
    expect(describeForAgent(DEFAULT_COMPOSER, "gpt-4o-mini")).toBe("");
    expect(
      describeForAgent({ mode: "chat", modelId: "gpt-4o-mini", presetId: null }, "gpt-4o-mini"),
    ).toBe("");
  });

  it("names a mode that is not Chat, and the tool it implies", () => {
    const line = describeForAgent({ mode: "image", modelId: null, presetId: null }, "gpt-4o-mini");
    expect(line).toContain("Image mode");
    expect(line).toContain("kaggle_run_preset");
  });

  it("names the preset the person picked", () => {
    const line = describeForAgent(
      { mode: "video", modelId: null, presetId: "wan2.1-t2v-1.3b" },
      "gpt-4o-mini",
    );
    expect(line).toContain("wan2.1-t2v-1.3b");
  });

  it("ignores a chat model while an image is being made", () => {
    const line = describeForAgent(
      { mode: "image", modelId: "other-model", presetId: null },
      "gpt-4o-mini",
    );
    expect(line).not.toContain("other-model");
  });

  it("names a model that differs from the configured default", () => {
    const line = describeForAgent(
      { mode: "chat", modelId: "other-model", presetId: null },
      "gpt-4o-mini",
    );
    expect(line).toContain("other-model");
    expect(line).toContain("gpt-4o-mini");
  });
});

describe("drafts", () => {
  it("drops empty drafts so an abandoned chat leaves nothing behind", () => {
    const drafts = withDraft(withDraft({}, "a", "hello"), "a", "");
    expect(drafts).toEqual({});
    expect(draftFor(drafts, "a")).toBe("");
  });

  it("returns the same object when clearing a draft that was never saved", () => {
    const drafts = { a: "hello" };
    expect(withDraft(drafts, "b", "")).toBe(drafts);
  });

  it("keeps one draft per chat", () => {
    const drafts = withDraft(withDraft({}, "a", "first"), "new", "second");
    expect(drafts).toEqual({ a: "first", new: "second" });
  });

  it("ignores saved values that are not text and caps what it keeps", () => {
    expect(sanitizeDrafts({ a: "text", b: 42, c: null })).toEqual({ a: "text" });
    expect(sanitizeDrafts(["nope"])).toEqual({});
    expect(sanitizeDrafts({ a: "x".repeat(30_000) })["a"]?.length).toBe(20_000);
  });
});
