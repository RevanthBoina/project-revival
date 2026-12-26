import { describe, expect, it } from "vitest";

import {
  describeStage,
  TASK_STAGES,
  taskRef,
  taskStage,
  type TaskStage,
} from "../../../expo/lib/tasks/contract";

describe("a task's stage", () => {
  it("follows Kaggle when the run has not started or has ended", () => {
    expect(taskStage("queued", null)).toBe("preparing");
    expect(taskStage("complete", "running")).toBe("ready");
    expect(taskStage("error", null)).toBe("failed");
    expect(taskStage("newScript", null)).toBe("failed");
    expect(taskStage("cancelRequested", "running")).toBe("stopped");
  });

  it("believes the notebook only while the run is running", () => {
    expect(taskStage("running", "finishing")).toBe("finishing");
    expect(taskStage("running", null)).toBe("running");
  });

  it("has an order the UI can draw", () => {
    expect(TASK_STAGES).toEqual(["preparing", "running", "finishing", "ready"]);
  });

  it("prints a percent only when one was measured", () => {
    expect(describeStage("running", 42.4)).toBe("Running · 42%");
    expect(describeStage("running", null)).toBe("Running");
  });
});

describe("the task a job came from", () => {
  it("keeps a readable record", () => {
    expect(taskRef({ kind: "image", preset: "flux.1-schnell", prompt: "a cat" })).toEqual({
      kind: "image",
      preset: "flux.1-schnell",
      prompt: "a cat",
    });
  });

  it("drops a record that is not one", () => {
    expect(taskRef({ kind: "audio", preset: "x", prompt: "y" })).toBeNull();
    expect(taskRef({ kind: "image", preset: "", prompt: "y" })).toBeNull();
    expect(taskRef(null)).toBeNull();
  });

  it("keeps a missing prompt readable rather than failing the whole job", () => {
    expect(taskRef({ kind: "video", preset: "wan2.1-t2v-1.3b" })?.prompt).toBe("");
  });

  it("only accepts stages it knows", () => {
    const stage: TaskStage = describeStage("ready", 100) === "Ready · 100%" ? "ready" : "failed";
    expect(stage).toBe("ready");
  });
});
