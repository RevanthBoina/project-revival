import { describe, expect, it } from "vitest";

import { latestProgress, STAGE_PREFIX } from "../../../expo/lib/tasks/progress";

const line = (payload: string) => `${STAGE_PREFIX} ${payload}`;

describe("reading a notebook's stage lines", () => {
  it("returns nothing before the notebook has printed one", () => {
    expect(latestProgress(null)).toBeNull();
    expect(latestProgress("installing packages\n")).toBeNull();
  });

  it("takes the last complete line, not the first", () => {
    const log = [
      line('{"stage":"preparing"}'),
      "some noise",
      line('{"stage":"running","percent":50,"note":"1 of 2"}'),
      line('{"stage":"running","percent":100}'),
    ].join("\n");
    expect(latestProgress(log, 7)).toEqual({
      stage: "running",
      percent: 100,
      note: null,
      at: 7,
    });
  });

  it("ignores a truncated tail instead of guessing", () => {
    const log = `${line('{"stage":"running","percent":10}')}\n${STAGE_PREFIX} {"stage":"fin`;
    expect(latestProgress(log)?.stage).toBe("running");
  });

  it("ignores lines whose stage is not one of ours", () => {
    const log = `${line('{"stage":"exploding"}')}\n${line("not json")}\n${STAGE_PREFIX} 42`;
    expect(latestProgress(log)).toBeNull();
  });

  it("clamps a percentage that is out of range and trims a long note", () => {
    const long = "x".repeat(500);
    const progress = latestProgress(line(`{"stage":"running","percent":250,"note":"${long}"}`));
    expect(progress?.percent).toBe(100);
    expect(progress?.note?.length).toBe(200);
  });

  it("finds a stage line that shares a line with other output", () => {
    const log = `stdout: ${line('{"stage":"finishing","percent":90}')} done`;
    expect(latestProgress(log)?.stage).toBe("finishing");
  });
});
