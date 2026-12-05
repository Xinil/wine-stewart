// Pass-through service worker: gives the app a fetch handler so browsers offer
// "Install" / "Add to Home Screen". It deliberately does not cache responses yet,
// so a redeployed Unraid container always serves the current bundle.
self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", () => {
  // No respondWith: the browser performs the normal network request.
});
