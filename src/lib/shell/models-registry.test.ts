import { describe, expect, it } from "vitest";

import {
  describeModel,
  findModel,
  MODEL_PRESETS,
  modelsForTask,
} from "../../../expo/lib/models/registry";

describe("the model registry", () => {
  it("lists only the presets this build can run", () => {
    expect(MODEL_PRESETS.map((preset) => preset.id)).toEqual(["flux.1-schnell", "wan2.1-t2v-1.3b"]);
  });

  it("gives every preset one accelerator, never both", () => {
    for (const preset of MODEL_PRESETS) {
      expect(["gpu", "tpu"]).toContain(preset.accelerator);
    }
  });

  it("keeps a preset experimental until a run has been verified", () => {
    for (const preset of MODEL_PRESETS) {
      expect(preset.status).toBe("experimental");
    }
  });

  it("finds a preset by id, and nothing for an unknown one", () => {
    expect(findModel("flux.1-schnell")?.label).toBe("FLUX.1 schnell");
    expect(findModel("flux.1-dev")).toBeNull();
    expect(findModel(null)).toBeNull();
  });

  it("filters by task", () => {
    expect(modelsForTask("image").map((preset) => preset.id)).toEqual(["flux.1-schnell"]);
    expect(modelsForTask("video").map((preset) => preset.id)).toEqual(["wan2.1-t2v-1.3b"]);
  });

  it("describes a preset with its task, accelerator and licence", () => {
    expect(describeModel(MODEL_PRESETS[0]!)).toBe("Image · GPU · Apache-2.0");
  });
});
