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
 * Opens the camera / file picker (web only) and returns a downscaled JPEG (~1600px long edge,
 * quality 0.85) as base64, plus a data URL for previewing in the modal.
 */
export async function pickLabelImage(maxEdge = 1600): Promise<PickedLabelImage | null> {
  if (typeof document === "undefined") return null;

  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
    input.setAttribute("capture", "environment");
    input.style.display = "none";
    document.body.appendChild(input);

    input.addEventListener("change", async () => {
      const file = input.files?.[0] ?? null;
      input.remove();
      if (!file) {
        resolve(null);
        return;
      }
      try {
        const bitmap = await loadBitmap(file);
        const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(bitmap.width * scale));
        canvas.height = Math.max(1, Math.round(bitmap.height * scale));
        const context = canvas.getContext("2d");
        if (!context) {
          resolve(null);
          return;
        }
        context.drawImage(bitmap.source, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
        const dataBase64 = dataUrl.split(",")[1] ?? "";
        if (!dataBase64) {
          resolve(null);
          return;
        }
        resolve({ dataBase64, mime: "image/jpeg", dataUrl });
      } catch {
        resolve(null);
      }
    });

    input.click();
  });
}
