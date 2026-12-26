// The one place model names live. v1 lists only the presets a run can actually be started from; anything the
// reference image shows beyond these is left out rather than advertised and then refused.

export type ModelTaskType = "image" | "video";

export type ModelStatus =
  /* Never produced a verified run from this app yet: the UI says so instead of implying it is proven. */
  | "experimental"
  /* A run of this preset has been checked end to end. */
  | "verified";

export interface ModelPreset {
  id: string;
  label: string;
  taskType: ModelTaskType;
  /** One accelerator per run, never both. */
  accelerator: "gpu" | "tpu";
  /** The public repository the notebook loads the weights from. */
  repository: string;
  license: string;
  status: ModelStatus;
}

export const MODEL_PRESETS: readonly ModelPreset[] = [
  {
    id: "flux.1-schnell",
    label: "FLUX.1 schnell",
    taskType: "image",
    accelerator: "gpu",
    repository: "black-forest-labs/FLUX.1-schnell",
    license: "Apache-2.0",
    status: "experimental",
  },
  {
    id: "wan2.1-t2v-1.3b",
    label: "Wan 2.1 T2V 1.3B",
    taskType: "video",
    accelerator: "gpu",
    repository: "Wan-AI/Wan2.1-T2V-1.3B",
    license: "Apache-2.0",
    status: "experimental",
  },
] as const;

export function findModel(id: string | null | undefined): ModelPreset | null {
  if (!id) return null;
  return MODEL_PRESETS.find((preset) => preset.id === id) ?? null;
}

/** Presets that can run a given task; the picker and the Models screen both read this. */
export function modelsForTask(taskType: ModelTaskType): ModelPreset[] {
  return MODEL_PRESETS.filter((preset) => preset.taskType === taskType);
}

/** What a row says under the name: the task and the accelerator it needs. */
export function describeModel(preset: ModelPreset): string {
  const task = preset.taskType === "image" ? "Image" : "Video";
  return `${task} · ${preset.accelerator.toUpperCase()} · ${preset.license}`;
}
