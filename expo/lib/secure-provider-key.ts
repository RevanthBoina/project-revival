import { createSecureCredentialStore, SecureStorageUnavailableError } from "./secure-credential";

// The chat provider's key is one small secret on this device; the store keeps it in the encrypted keychain.
const store = createSecureCredentialStore("emptyface.openai-compatible-key");

export class SecureKeyStorageError extends Error {
  constructor() {
    super("Secure storage for the provider key is not available in this app install.");
    this.name = "SecureKeyStorageError";
  }
}

function rethrow(): never {
  throw new SecureKeyStorageError();
}

export async function saveProviderKey(value: string): Promise<"device" | "preview"> {
  try {
    return await store.save(value);
  } catch (error) {
    if (error instanceof SecureStorageUnavailableError) rethrow();
    throw error;
  }
}

export async function readProviderKey(): Promise<string | null> {
  try {
    return await store.read();
  } catch (error) {
    if (error instanceof SecureStorageUnavailableError) rethrow();
    throw error;
  }
}

export async function removeProviderKey(): Promise<void> {
  try {
    await store.remove();
  } catch (error) {
    if (error instanceof SecureStorageUnavailableError) rethrow();
    throw error;
  }
}
