// Post-export step for the Expo Web single-page bundle.
//
// Expo's `output: "single"` uses its own HTML template and ignores `src/app/+html.tsx`,
// so the PWA tags are injected here after `expo export`. The script is idempotent.
import { readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const indexPath = resolve(root, "dist/index.html");

if (!existsSync(indexPath)) {
  console.error(`[pwa] ${indexPath} not found - run expo export first`);
  process.exit(1);
}

const theme = "#140d10";
const tags = [
  `<link rel="manifest" href="/manifest.webmanifest"/>`,
  `<meta name="theme-color" content="${theme}"/>`,
  // Paint the page background before React mounts: otherwise the browser's white canvas shows
  // above/below the app (worst on iOS standalone, where the status-bar strip is visible).
  `<meta name="color-scheme" content="dark"/>`,
  `<style>html,body{background:${theme};color-scheme:dark}body{overscroll-behavior-y:none}</style>`,
  `<meta name="description" content="Self-hosted wine cellar tracker"/>`,
  `<meta name="apple-mobile-web-app-capable" content="yes"/>`,
  `<meta name="mobile-web-app-capable" content="yes"/>`,
  `<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent"/>`,
  `<meta name="apple-mobile-web-app-title" content="Wine Stewart"/>`,
  // iOS Safari only asks for /apple-touch-icon.png, so serve it from the root; ?v=2 busts the
  // cached icon from older builds.
  `<link rel="icon" type="image/x-icon" href="/favicon.ico?v=2"/>`,
  `<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png?v=2"/>`,
  `<link rel="icon" type="image/png" sizes="32x32" href="/icons/favicon-32x32.png?v=2"/>`,
  `<link rel="icon" type="image/png" sizes="16x16" href="/icons/favicon-16x16.png?v=2"/>`,
  `<link rel="shortcut icon" href="/favicon.ico?v=2"/>`,
].join("\n    ");

let html = await readFile(indexPath, "utf8");

if (html.includes("manifest.webmanifest")) {
  console.log("[pwa] tags already present, nothing to do");
  process.exit(0);
}

if (!html.includes('name="viewport"')) {
  console.error("[pwa] viewport meta missing - template changed, update scripts/inject-pwa.mjs");
  process.exit(1);
}

// Let the app paint under the iPhone notch when launched from the home screen.
html = html.replace(
  /<meta name="viewport" content="[^"]*"/,
  '<meta name="viewport" content="width=device-width, initial-scale=1, shrink-to-fit=no, viewport-fit=cover"'
);

html = html.replace("</head>", `  ${tags}\n  </head>`);

await writeFile(indexPath, html, "utf8");
console.log("[pwa] injected manifest, theme colour and iOS standalone meta tags");
