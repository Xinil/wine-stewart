export interface PickedLabelImage {
  dataBase64: string;
  mime: "image/jpeg";
  /** data: URL for the in-modal preview. */
  dataUrl: string;
}

async function loadBitmap(file: File): Promise<{ width: number; height: number; source: CanvasImageSource }> {
  if (typeof createImageBitmap === "function") {
    const bitmap = await createImageBitmap(file);
    return { width: bitmap.width, height: bitmap.height, source: bitmap };
  }
  const url = URL.createObjectURL(file);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error("Could not read image"));
      element.src = url;
    });
    return { width: image.naturalWidth, height: image.naturalHeight, source: image };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Opens the photo picker (web only) and returns a downscaled JPEG (~1600px long edge, quality 0.85)
 * as base64 plus a data URL for previewing.
 *
 * `capture: true` asks phones for the camera directly; without it the OS offers photo library /
 * files. Cancelling resolves to null: the `cancel` event covers modern browsers, and a window-focus
 * fallback catches the rest (when the picker closes with no file selected).
 */
export async function pickLabelImage(options: { capture?: boolean } = {}): Promise<PickedLabelImage | null> {
  if (typeof document === "undefined") return null;

  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
    if (options.capture) input.setAttribute("capture", "environment");
    input.style.display = "none";
    document.body.appendChild(input);

    let settled = false;
    let processing = false;
    let focusTimer: number | undefined;

    const cleanup = () => {
      if (focusTimer) window.clearTimeout(focusTimer);
      window.removeEventListener("focus", onFocus);
      input.remove();
    };

    const finish = (value: PickedLabelImage | null) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(value);
    };

    const onFocus = () => {
      // The picker just closed. Give `change` a moment to fire, then treat an empty selection as a
      // cancel so the caller never hangs on a promise that will not resolve.
      focusTimer = window.setTimeout(() => {
        if (settled || processing) return;
        if (input.files && input.files.length > 0) return;
        finish(null);
      }, 500);
    };
    window.addEventListener("focus", onFocus);
    input.addEventListener("cancel", () => finish(null));

    input.addEventListener("change", async () => {
      processing = true;
      const file = input.files?.[0] ?? null;
      if (!file) {
        finish(null);
        return;
      }
      try {
        const bitmap = await loadBitmap(file);
        const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(bitmap.width * scale));
        canvas.height = Math.max(1, Math.round(bitmap.height * scale));
        const context = canvas.getContext("2d");
        if (!context) {
          finish(null);
          return;
        }
        context.drawImage(bitmap.source, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
        const dataBase64 = dataUrl.split(",")[1] ?? "";
        finish(dataBase64 ? { dataBase64, mime: "image/jpeg", dataUrl } : null);
      } catch {
        finish(null);
      }
    });

    input.click();
  });
}
