import { Platform } from "react-native";
import Constants from "expo-constants";

const API_PORT = 4000;

function stripTrailingSlash(value: string): string {
  return value.replace(/\/+$/, "");
}

/** Accepts "host:4000/api", "http://host:4000/api" or "/api" and returns a usable base URL. */
export function normalizeBaseUrl(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith("/")) {
    return stripTrailingSlash(trimmed);
  }
  return stripTrailingSlash(`http://${trimmed}`);
}

/**
 * Web: same-origin `/api` when served by the unified Express host (Unraid), and
 * http://localhost:4000/api while Expo's dev server (port 8081) is serving the bundle.
 * Native: derive the LAN host Metro is served from so a phone reaches the same machine.
 */
export function defaultApiBaseUrl(): string {
  if (Platform.OS === "web") {
    if (typeof window !== "undefined" && window.location?.origin) {
      const origin = window.location.origin;
      if (origin.includes(":8081")) return `http://localhost:${API_PORT}/api`;
      return `${origin}/api`;
    }
    return `http://localhost:${API_PORT}/api`;
  }

  const hostUri = Constants.expoConfig?.hostUri;
  const host = hostUri?.split(":")[0];
  if (host && host !== "localhost" && host !== "127.0.0.1") {
    return `http://${host}:${API_PORT}/api`;
  }
  return `http://localhost:${API_PORT}/api`;
}

/**
 * Precedence: user override stored on the device, then the build-time EXPO_PUBLIC_API_URL
 * (EAS profiles point this at the Unraid host), then the platform default.
 */
export function resolveApiBaseUrl(override?: string | null): string {
  if (override && override.trim()) return normalizeBaseUrl(override);

  const buildTime = process.env.EXPO_PUBLIC_API_URL?.trim();
  if (buildTime) return normalizeBaseUrl(buildTime);

  return defaultApiBaseUrl();
}

/** True when the base URL is a relative path (same-origin deployment). */
export function isRelativeBaseUrl(value: string): boolean {
  return value.startsWith("/");
}
