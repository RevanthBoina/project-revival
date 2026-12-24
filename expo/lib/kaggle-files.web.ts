/**
 * Browser preview storage for notebook outputs. The bytes live in IndexedDB, so a saved file survives a reload
 * the way the device store survives a restart, and a file is only reported as saved after the blob is stored.
 */
const DATABASE = "emptyface-kaggle-files";
const STORE = "files";
const PREFIX = "idb://";

export class ArtifactSaveError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ArtifactSaveError";
  }
}

interface StoredFile {
  key: string;
  name: string;
  blob: Blob;
  bytes: number;
  savedAt: number;
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new ArtifactSaveError("This browser cannot keep downloaded files."));
      return;
    }
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE))
        database.createObjectStore(STORE, { keyPath: "key" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(new ArtifactSaveError("This browser could not open its file storage."));
  });
}

async function withStore<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const database = await openDatabase();
  return new Promise<T>((resolve, reject) => {
    const transaction = database.transaction(STORE, mode);
    const request = run(transaction.objectStore(STORE));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new ArtifactSaveError("This browser could not save the file."));
    transaction.oncomplete = () => database.close();
  });
}

function keyFor(folder: string, name: string): string {
  return `${folder}/${name}`;
}

export async function saveArtifactFile(options: {
  url: string;
  fileName: string;
  folder: string;
}): Promise<{ uri: string; bytes: number }> {
  let response: Response;
  try {
    response = await fetch(options.url);
  } catch {
    throw new ArtifactSaveError("The file did not download. Check the connection and try again.");
  }
  if (!response.ok) {
    throw new ArtifactSaveError("Kaggle's download link expired. Refresh the run and try again.");
  }
  const blob = await response.blob();
  if (blob.size <= 0)
    throw new ArtifactSaveError("Kaggle returned an empty file. Refresh the run and try again.");
  const key = keyFor(options.folder, options.fileName);
  const record: StoredFile = {
    key,
    name: options.fileName,
    blob,
    bytes: blob.size,
    savedAt: Date.now(),
  };
  await withStore("readwrite", (store) => store.put(record) as IDBRequest<IDBValidKey>);
  return { uri: `${PREFIX}${key}`, bytes: blob.size };
}

export async function artifactExists(uri: string): Promise<boolean> {
  if (!uri.startsWith(PREFIX)) return false;
  try {
    const record = await withStore<StoredFile | undefined>("readonly", (store) =>
      store.get(uri.slice(PREFIX.length)),
    );
    return Boolean(record && record.bytes > 0);
  } catch {
    return false;
  }
}

export async function deleteArtifactFile(uri: string): Promise<void> {
  if (!uri.startsWith(PREFIX)) return;
  await withStore("readwrite", (store) => store.delete(uri.slice(PREFIX.length)));
}

export async function openArtifact(uri: string, name: string): Promise<void> {
  if (!uri.startsWith(PREFIX)) throw new ArtifactSaveError("That file is no longer available.");
  const record = await withStore<StoredFile | undefined>("readonly", (store) =>
    store.get(uri.slice(PREFIX.length)),
  );
  if (!record || record.bytes <= 0)
    throw new ArtifactSaveError("That file is no longer available.");
  const url = URL.createObjectURL(record.blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.rel = "noopener";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  // The download holds the blob; dropping the URL after a moment keeps the page from leaking it.
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
