import { Platform } from "react-native";

/**
 * One small secret kept in the device's encrypted store: the chat provider key, the Kaggle API key.
 *
 * On iOS and Android this is Expo SecureStore (Keychain / Keystore). The browser preview has no such store,
 * so a value lives in memory for the life of the page and is never written to localStorage.
 */
export interface SecureCredentialStore {
  /** Returns where the value went: the device's encrypted store, or this browser preview's memory. */
  save(value: string): Promise<"device" | "preview">;
  read(): Promise<string | null>;
  remove(): Promise<void>;
}

export class SecureStorageUnavailableError extends Error {
  constructor() {
    super("Encrypted storage is not available in this app install.");
    this.name = "SecureStorageUnavailableError";
  }
}

const previewValues = new Map<string, string>();

export function createSecureCredentialStore(key: string): SecureCredentialStore {
  return {
    async save(value) {
      if (Platform.OS === "web") {
        previewValues.set(key, value);
        return "preview";
      }
      try {
        const store = await import("expo-secure-store");
        await store.setItemAsync(key, value);
        return "device";
      } catch {
        throw new SecureStorageUnavailableError();
      }
    },

    async read() {
      if (Platform.OS === "web") return previewValues.get(key) ?? null;
      try {
        const store = await import("expo-secure-store");
        return await store.getItemAsync(key);
      } catch {
        throw new SecureStorageUnavailableError();
      }
    },

    async remove() {
      if (Platform.OS === "web") {
        previewValues.delete(key);
        return;
      }
      try {
        const store = await import("expo-secure-store");
        await store.deleteItemAsync(key);
      } catch {
        throw new SecureStorageUnavailableError();
      }
    },
  };
}
