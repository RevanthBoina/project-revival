import { Platform } from "react-native";

const SECRET_KEY = "emptyface.openai-compatible-key";
let previewKey: string | null = null;

export class SecureKeyStorageError extends Error {
  constructor() {
    super("Secure storage for the provider key is not available in this app install.");
  }
}

export async function saveProviderKey(value: string): Promise<"device" | "preview"> {
  if (Platform.OS === "web") {
    previewKey = value;
    return "preview";
  }
  try {
    const store = await import("expo-secure-store");
    await store.setItemAsync(SECRET_KEY, value);
    return "device";
  } catch {
    throw new SecureKeyStorageError();
  }
}

export async function readProviderKey(): Promise<string | null> {
  if (Platform.OS === "web") return previewKey;
  try {
    const store = await import("expo-secure-store");
    return await store.getItemAsync(SECRET_KEY);
  } catch {
    throw new SecureKeyStorageError();
  }
}

export async function removeProviderKey(): Promise<void> {
  if (Platform.OS === "web") {
    previewKey = null;
    return;
  }
  try {
    const store = await import("expo-secure-store");
    await store.deleteItemAsync(SECRET_KEY);
  } catch {
    throw new SecureKeyStorageError();
  }
}