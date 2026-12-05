import { Platform } from "react-native";

/**
 * Register the pass-through service worker so mobile browsers offer "Add to Home Screen".
 * Only runs on web in production builds; dev keeps a clean cache.
 */
export function registerServiceWorker(): void {
  if (Platform.OS !== "web") return;
  if (process.env.NODE_ENV !== "production") return;
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;

  navigator.serviceWorker.register("/sw.js").catch(() => {
    // Registration failures are non-fatal; the app still works as a normal web page.
  });
}
