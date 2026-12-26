import { describe, expect, it } from "vitest";

import {
  aspectOf,
  buildManifest,
  encodeManifest,
  imageParams,
  isTaskManifest,
  outputNameFor,
  videoParams,
} from "../../../expo/lib/tasks/manifest";
import { presetNotebook } from "../../../expo/lib/tasks/runner";

const imageManifest = () =>
  buildManifest({
    task: "image",
    preset: "flux.1-schnell",
    repository: "black-forest-labs/FLUX.1-schnell",
    prompt: "a neon rooftop at night",
    params: imageParams(2, "16:9"),
  });

describe("building a manifest", () => {
  it("keeps what the run needs and names its output", () => {
    const manifest = imageManifest();
    expect(manifest?.outputName).toBe("emptyface.png");
    expect(manifest?.params).toEqual({ aspect: "16:9", count: 2 });
    expect(outputNameFor("video")).toBe("emptyface.mp4");
  });

  it("refuses a run with nothing to make", () => {
    expect(
      buildManifest({
        task: "image",
        preset: "flux.1-schnell",
        repository: "black-forest-labs/FLUX.1-schnell",
        prompt: "   ",
        params: imageParams(1, "1:1"),
      }),
    ).toBeNull();
  });

  it("clamps the parameters the form offers", () => {
    expect(imageParams(99, "wide")).toEqual({ aspect: "1:1", count: 4 });
    expect(imageParams(0, "9:16")).toEqual({ aspect: "9:16", count: 1 });
    expect(videoParams(30, "1:1")).toEqual({ aspect: "1:1", seconds: 5 });
    expect(videoParams(1, "nonsense")).toEqual({ aspect: "16:9", seconds: 2 });
    expect(aspectOf("4:3")).toBe("4:3");
  });

  it("validates a manifest it holds", () => {
    expect(isTaskManifest(imageManifest())).toBe(true);
    expect(isTaskManifest({ ...imageManifest(), version: 2 })).toBe(false);
    expect(isTaskManifest({ ...imageManifest(), params: null })).toBe(false);
  });
});

describe("handing the manifest to the notebook", () => {
  it("encodes as base64 so a prompt cannot break the Python", () => {
    const manifest = buildManifest({
      task: "image",
      preset: "flux.1-schnell",
      repository: "black-forest-labs/FLUX.1-schnell",
      prompt: 'quote " and backslash \\ and a newline\nand émoji 🎬',
      params: imageParams(1, "1:1"),
    })!;
    const encoded = encodeManifest(manifest);
    expect(encoded).toMatch(/^[A-Za-z0-9+/]+=*$/);
    const decoded = JSON.parse(Buffer.from(encoded, "base64").toString("utf8"));
    expect(decoded.prompt).toBe(manifest.prompt);
  });

  it("generates a notebook that reports stages and writes the output", () => {
    const code = presetNotebook(imageManifest()!);
    expect(code).toContain("EMPTYFACE_STAGE");
    expect(code).toContain('stage("preparing"');
    expect(code).toContain('stage("ready", 100');
    expect(code).toContain("os.path.join(OUT_DIR, name)");
    expect(code).toContain("width=1024");
    expect(code).toContain("height=576");
    expect(code).toContain('MANIFEST["prompt"]');
  });

  it("generates a video notebook with the frame count it was asked for", () => {
    const manifest = buildManifest({
      task: "video",
      preset: "wan2.1-t2v-1.3b",
      repository: "Wan-AI/Wan2.1-T2V-1.3B",
      prompt: "waves at dusk",
      params: videoParams(4, "9:16"),
    })!;
    const code = presetNotebook(manifest);
    expect(code).toContain("frames = 65");
    expect(code).toContain("export_to_video");
    expect(code).toContain("emptyface.mp4");
  });
});
