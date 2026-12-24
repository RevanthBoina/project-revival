import { Linking } from "react-native";

/**
 * Notebook outputs on the device. A file is only ever reported as saved after the download finished and the
 * bytes are on disk, so the Library never lists a file the user cannot open.
 */
const FOLDER = "kaggle-outputs";

export class ArtifactSaveError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ArtifactSaveError";
  }
}

/** Never let a notebook-chosen name escape the app's own folder. */
function safeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "output";
  const cleaned = base
    .replace(/[^A-Za-z0-9._ -]+/g, "_")
    .replace(/^[.\s]+/, "")
    .trim();
  return (cleaned || "output").slice(0, 120);
}

function safeFolder(jobId: string): string {
  return jobId.replace(/[^A-Za-z0-9._-]+/g, "_").slice(0, 80) || "run";
}

export async function saveArtifactFile(options: {
  url: string;
  fileName: string;
  /** Groups one run's files together, e.g. `owner-notebook-v3`. */
  folder: string;
}): Promise<{ uri: string; bytes: number }> {
  const { Directory, File, Paths } = await import("expo-file-system");
  let target;
  try {
    const directory = new Directory(Paths.document, FOLDER, safeFolder(options.folder));
    directory.create({ intermediates: true, idempotent: true });
    target = new File(directory, safeFileName(options.fileName));
  } catch {
    throw new ArtifactSaveError("The app could not open its storage for downloaded files.");
  }

  try {
    const file = await File.downloadFileAsync(options.url, target, { idempotent: true });
    const bytes = typeof file.size === "number" ? file.size : 0;
    if (!file.exists || bytes <= 0) {
      try {
        if (file.exists) file.delete();
      } catch {
        // Nothing to clean up.
      }
      throw new ArtifactSaveError(
        "Kaggle's download link returned an empty file. Refresh the run and try again.",
      );
    }
    return { uri: file.uri, bytes };
  } catch (error) {
    if (error instanceof ArtifactSaveError) throw error;
    throw new ArtifactSaveError(
      "The file did not download completely. Check the connection and try again; expired Kaggle links are refreshed on retry.",
    );
  }
}

export async function artifactExists(uri: string): Promise<boolean> {
  try {
    const { File } = await import("expo-file-system");
    return new File(uri).exists;
  } catch {
    return false;
  }
}

export async function deleteArtifactFile(uri: string): Promise<void> {
  const { File } = await import("expo-file-system");
  const file = new File(uri);
  if (file.exists) file.delete();
}

/** Opens a saved file in the system viewer when the platform can preview it. */
export async function openArtifact(uri: string, _name: string): Promise<void> {
  const { File } = await import("expo-file-system");
  const file = new File(uri);
  if (!file.exists) throw new ArtifactSaveError("That file is no longer on this device.");
  try {
    if (await File.canPreview(file)) {
      await File.preview(file);
      return;
    }
  } catch {
    // Fall through to handing the file to the system.
  }
  await Linking.openURL(uri);
}
