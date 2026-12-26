// The record a preset run is made of. The app builds it, the notebook reads it, and both agree on one shape:
// what to make, from which repository, with which parameters, and what the output file is called.
import { isTaskKind, type TaskKind } from "./contract";

export type AspectRatio = "1:1" | "16:9" | "9:16" | "4:3" | "3:4";

export const ASPECT_RATIOS: readonly AspectRatio[] = ["1:1", "16:9", "9:16", "4:3", "3:4"];

export interface ImageParams {
  aspect: AspectRatio;
  /** 1–4 images per run. */
  count: number;
}

export interface VideoParams {
  aspect: AspectRatio;
  /** 2–5 seconds; longer runs cost more GPU time than v1 offers. */
  seconds: number;
}

export type TaskParams = ImageParams | VideoParams;

export interface TaskManifest {
  version: 1;
  task: TaskKind;
  /** The registry id this run came from. */
  preset: string;
  /** The public repository the notebook loads the weights from. */
  repository: string;
  prompt: string;
  params: TaskParams;
  /** The file the notebook writes into /kaggle/working. */
  outputName: string;
}

export const MAX_PROMPT_LENGTH = 2000;
const MAX_REPOSITORY_LENGTH = 120;

export function aspectOf(value: unknown, fallback: AspectRatio = "1:1"): AspectRatio {
  return (ASPECT_RATIOS as readonly unknown[]).includes(value) ? (value as AspectRatio) : fallback;
}

export function imageParams(count: unknown, aspect: unknown): ImageParams {
  const parsed = typeof count === "number" && Number.isFinite(count) ? Math.round(count) : 1;
  return { aspect: aspectOf(aspect), count: Math.min(4, Math.max(1, parsed)) };
}

export function videoParams(seconds: unknown, aspect: unknown): VideoParams {
  const parsed = typeof seconds === "number" && Number.isFinite(seconds) ? Math.round(seconds) : 5;
  return { aspect: aspectOf(aspect, "16:9"), seconds: Math.min(5, Math.max(2, parsed)) };
}

export function outputNameFor(task: TaskKind): string {
  return task === "image" ? "emptyface.png" : "emptyface.mp4";
}

/** A manifest, or null when a field could not be read as itself. Nothing is defaulted in a saved record. */
export function buildManifest(input: {
  task: TaskKind;
  preset: string;
  repository: string;
  prompt: string;
  params: TaskParams;
}): TaskManifest | null {
  const prompt = input.prompt.replace(/\s+$/g, "").slice(0, MAX_PROMPT_LENGTH);
  if (prompt.trim().length === 0) return null;
  if (input.preset.length === 0 || input.preset.length > 100) return null;
  if (input.repository.length === 0 || input.repository.length > MAX_REPOSITORY_LENGTH) return null;
  if (!isTaskKind(input.task)) return null;
  return {
    version: 1,
    task: input.task,
    preset: input.preset,
    repository: input.repository,
    prompt,
    params:
      input.task === "image"
        ? imageParams((input.params as ImageParams).count, (input.params as ImageParams).aspect)
        : videoParams((input.params as VideoParams).seconds, (input.params as VideoParams).aspect),
    outputName: outputNameFor(input.task),
  };
}

export function isTaskManifest(value: unknown): value is TaskManifest {
  if (!value || typeof value !== "object") return false;
  const manifest = value as Partial<TaskManifest>;
  if (manifest.version !== 1) return false;
  if (!isTaskKind(manifest.task)) return false;
  if (typeof manifest.preset !== "string" || typeof manifest.repository !== "string") return false;
  if (typeof manifest.prompt !== "string" || typeof manifest.outputName !== "string") return false;
  if (!manifest.params || typeof manifest.params !== "object") return false;
  const params = manifest.params as Partial<ImageParams & VideoParams>;
  if (typeof params.aspect !== "string") return false;
  return manifest.task === "image"
    ? typeof params.count === "number"
    : typeof params.seconds === "number";
}

/**
 * The manifest as the notebook receives it: base64 of the JSON, so a prompt containing quotes, newlines or
 * backslashes cannot break the generated Python.
 */
export function encodeManifest(manifest: TaskManifest): string {
  return base64Encode(JSON.stringify(manifest));
}

/** UTF-8 bytes of a string, without depending on a browser or Node implementation. */
function utf8Bytes(text: string): number[] {
  const bytes: number[] = [];
  for (const character of text) {
    const code = character.codePointAt(0) ?? 0;
    if (code < 0x80) {
      bytes.push(code);
    } else if (code < 0x800) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code < 0x10000) {
      bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    } else {
      bytes.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f),
      );
    }
  }
  return bytes;
}

/** UTF-8 safe base64 for the manifest handed to the notebook. */
function base64Encode(text: string): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  const bytes = utf8Bytes(text);
  let out = "";
  for (let index = 0; index < bytes.length; index += 3) {
    const a = bytes[index] ?? 0;
    const b = bytes[index + 1] ?? 0;
    const c = bytes[index + 2] ?? 0;
    const chunk = (a << 16) | (b << 8) | c;
    out += alphabet[(chunk >> 18) & 63];
    out += alphabet[(chunk >> 12) & 63];
    out += index + 1 < bytes.length ? alphabet[(chunk >> 6) & 63] : "=";
    out += index + 2 < bytes.length ? alphabet[chunk & 63] : "=";
  }
  return out;
}
