import { Platform } from "react-native";
import * as SecureStore from "expo-secure-store";

/**
 * Cross-platform key/value storage: localStorage on web, expo-secure-store on native.
 * Everything is async so screens do not have to care which platform they run on.
 */
const isWeb = Platform.OS === "web";

export const storageKeys = {
  token: "wine-stewart.token",
  apiBaseUrl: "wine-stewart.apiBaseUrl",
  activeInventoryId: "wine-stewart.activeInventoryId",
} as const;

export async function getStoredValue(key: string): Promise<string | null> {
  if (isWeb) {
    if (typeof window === "undefined" || !window.localStorage) return null;
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  }
  try {
    return await SecureStore.getItemAsync(key);
  } catch {
    return null;
  }
}

export async function setStoredValue(key: string, value: string): Promise<void> {
  if (isWeb) {
    if (typeof window === "undefined" || !window.localStorage) return;
    try {
      window.localStorage.setItem(key, value);
    } catch {
      // Storage can be disabled (private mode); the session then lasts until reload.
    }
    return;
  }
  try {
    await SecureStore.setItemAsync(key, value);
  } catch {
    // Ignore keychain failures; the in-memory session still works.
  }
}

export async function removeStoredValue(key: string): Promise<void> {
  if (isWeb) {
    if (typeof window === "undefined" || !window.localStorage) return;
    try {
      window.localStorage.removeItem(key);
    } catch {
      // ignore
    }
    return;
  }
  try {
    await SecureStore.deleteItemAsync(key);
  } catch {
    // ignore
  }
}
