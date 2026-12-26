// What the Library shows and how it is filtered. Pure: the screen reads this, nothing here touches files.
import type { SavedArtifact } from "./kaggle";

export type FileKind = "image" | "video" | "audio" | "data" | "doc";

export type LibraryFilter = "all" | "images" | "videos" | "data" | "docs";

export const LIBRARY_FILTERS: { label: string; value: LibraryFilter }[] = [
  { label: "All", value: "all" },
  { label: "Images", value: "images" },
  { label: "Videos", value: "videos" },
  { label: "Data", value: "data" },
  { label: "Docs", value: "docs" },
];

const IMAGE = ["png", "jpg", "jpeg", "webp", "gif", "bmp"];
const VIDEO = ["mp4", "mov", "webm", "mkv", "avi"];
const AUDIO = ["mp3", "wav", "flac", "ogg", "m4a"];
const DATA = ["csv", "tsv", "json", "parquet", "npy", "npz", "pkl", "pt", "safetensors"];
const DOC = ["txt", "md", "pdf", "ipynb", "py", "log"];

export function extensionOf(name: string): string {
  const dot = name.lastIndexOf(".");
  if (dot < 0 || dot === name.length - 1) return "";
  return name.slice(dot + 1).toLowerCase();
}

/** The kind of file a name says it is; anything unrecognised reads as a document. */
export function fileKind(name: string): FileKind {
  const extension = extensionOf(name);
  if (IMAGE.includes(extension)) return "image";
  if (VIDEO.includes(extension)) return "video";
  if (AUDIO.includes(extension)) return "audio";
  if (DATA.includes(extension)) return "data";
  return "doc";
}

const FILTER_KINDS: Record<Exclude<LibraryFilter, "all">, FileKind[]> = {
  images: ["image"],
  videos: ["video"],
  data: ["data"],
  docs: ["doc", "audio"],
};

export function artifactsIn(artifacts: SavedArtifact[], filter: LibraryFilter): SavedArtifact[] {
  const kept =
    filter === "all"
      ? artifacts
      : artifacts.filter((item) => FILTER_KINDS[filter].includes(fileKind(item.name)));
  return [...kept].sort((a, b) => b.savedAt - a.savedAt);
}

/** `3 images · 2 videos`, skipping counts that are zero; empty when nothing is saved. */
export function librarySummary(artifacts: SavedArtifact[]): string {
  if (artifacts.length === 0) return "";
  const counts = new Map<FileKind, number>();
  for (const artifact of artifacts) {
    const kind = fileKind(artifact.name);
    counts.set(kind, (counts.get(kind) ?? 0) + 1);
  }
  const order: FileKind[] = ["image", "video", "data", "doc", "audio"];
  const words: Record<FileKind, [string, string]> = {
    image: ["image", "images"],
    video: ["video", "videos"],
    audio: ["audio file", "audio files"],
    data: ["data file", "data files"],
    doc: ["document", "documents"],
  };
  return order
    .filter((kind) => (counts.get(kind) ?? 0) > 0)
    .map((kind) => {
      const count = counts.get(kind) ?? 0;
      const [singular, plural] = words[kind];
      return `${count} ${count === 1 ? singular : plural}`;
    })
    .join(" · ");
}

/** The filters worth showing: those with something behind them, plus All. */
export function availableFilters(artifacts: SavedArtifact[]): LibraryFilter[] {
  return LIBRARY_FILTERS.map((item) => item.value).filter(
    (value) => value === "all" || artifactsIn(artifacts, value).length > 0,
  );
}
