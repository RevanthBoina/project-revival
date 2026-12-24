import { createSecureCredentialStore, SecureStorageUnavailableError } from "./secure-credential";

/**
 * The user's own Kaggle API key, kept in the device's encrypted store and sent with each Kaggle request the app
 * asks the backend to make. It is never written to app state, logs, or the account.
 */
export interface KaggleCredential {
  username: string;
  key: string;
}

const store = createSecureCredentialStore("emptyface.kaggle-credential");

export class KaggleCredentialStorageError extends Error {
  constructor() {
    super(
      "Encrypted storage is not available in this app install, so the Kaggle key was not saved.",
    );
    this.name = "KaggleCredentialStorageError";
  }
}

function rethrowStorage(): never {
  throw new KaggleCredentialStorageError();
}

export async function saveKaggleCredential(
  credential: KaggleCredential,
): Promise<"device" | "preview"> {
  try {
    return await store.save(
      JSON.stringify({ username: credential.username.trim(), key: credential.key.trim() }),
    );
  } catch (error) {
    if (error instanceof SecureStorageUnavailableError) rethrowStorage();
    throw error;
  }
}

export async function readKaggleCredential(): Promise<KaggleCredential | null> {
  let raw: string | null;
  try {
    raw = await store.read();
  } catch (error) {
    if (error instanceof SecureStorageUnavailableError) return null;
    throw error;
  }
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<KaggleCredential>;
    if (typeof value.username !== "string" || typeof value.key !== "string") return null;
    if (!value.username.trim() || !value.key.trim()) return null;
    return { username: value.username.trim(), key: value.key.trim() };
  } catch {
    return null;
  }
}

export async function removeKaggleCredential(): Promise<void> {
  try {
    await store.remove();
  } catch (error) {
    if (error instanceof SecureStorageUnavailableError) return;
    throw error;
  }
}

export interface PastedKaggleToken {
  /** From kaggle.json or a `username:key` line; null when only the key was pasted. */
  username: string | null;
  key: string;
}

/**
 * Kaggle's "Create New Token" downloads `kaggle.json` holding the username and key. Users also copy the pair or
 * just the key, so all three shapes are accepted here.
 */
export function parsePastedKaggleToken(raw: string): PastedKaggleToken | null {
  const text = raw.trim();
  if (!text) return null;
  if (text.startsWith("{")) {
    try {
      const value = JSON.parse(text) as { username?: unknown; key?: unknown };
      const username = typeof value.username === "string" ? value.username.trim() : "";
      const key = typeof value.key === "string" ? value.key.trim() : "";
      return key ? { username: username || null, key } : null;
    } catch {
      return null;
    }
  }
  const pair = /^([A-Za-z0-9][A-Za-z0-9._-]{0,63})\s*:\s*(\S+)$/.exec(text);
  if (pair) return { username: pair[1] ?? null, key: pair[2] ?? "" };
  // A bare key: the username field supplies the account name.
  return /^[A-Za-z0-9._-]{8,512}$/.test(text) ? { username: null, key: text } : null;
}
