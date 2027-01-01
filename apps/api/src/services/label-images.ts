import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { eq } from "drizzle-orm";
import { db } from "../db/index.js";
import { wines } from "../db/schema.js";
import { ApiError } from "../http/errors.js";
import { imageDir } from "../config.js";

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const EXT_BY_MIME: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

function decodeBase64(dataBase64: string): Buffer {
  const cleaned = dataBase64.includes(",") ? dataBase64.split(",").pop() ?? "" : dataBase64;
  const buffer = Buffer.from(cleaned, "base64");
  if (buffer.length === 0) throw ApiError.badRequest("Image payload is empty", "IMAGE_EMPTY");
  if (buffer.length > MAX_IMAGE_BYTES) {
    throw new ApiError(413, "IMAGE_TOO_LARGE", "Label image is larger than 10 MB");
  }
  return buffer;
}

/** Writes the label photo to IMAGE_DIR and records filename/mime/timestamp on the wine row. */
export async function saveLabelImage(
  wineId: string,
  dataBase64: string,
  mime: string
): Promise<{ path: string; updatedAt: Date }> {
  const ext = EXT_BY_MIME[mime];
  if (!ext) throw ApiError.badRequest(`Unsupported image type ${mime}`, "IMAGE_TYPE_UNSUPPORTED");

  const buffer = decodeBase64(dataBase64);
  const dir = resolve(imageDir());
  await mkdir(dir, { recursive: true });

  const filename = `${wineId}.${ext}`;
  await writeFile(join(dir, filename), buffer);

  const updatedAt = new Date();
  const rows = await db
    .update(wines)
    .set({ labelImagePath: filename, labelImageMime: mime, labelImageUpdatedAt: updatedAt })
    .where(eq(wines.id, wineId))
    .returning({ id: wines.id });
  if (!rows[0]) throw ApiError.notFound("Wine not found", "WINE_NOT_FOUND");

  return { path: filename, updatedAt };
}

export interface LabelImageFile {
  buffer: Buffer;
  mime: string;
  updatedAt: Date | null;
}

export async function readLabelImage(wineId: string): Promise<LabelImageFile | null> {
  const rows = await db
    .select({
      path: wines.labelImagePath,
      mime: wines.labelImageMime,
      updatedAt: wines.labelImageUpdatedAt,
    })
    .from(wines)
    .where(eq(wines.id, wineId))
    .limit(1);
  const row = rows[0];
  if (!row?.path) return null;

  try {
    const buffer = await readFile(join(resolve(imageDir()), row.path));
    return { buffer, mime: row.mime ?? "image/jpeg", updatedAt: row.updatedAt };
  } catch {
    // Row points at a file that is gone (restored DB without the volume): behave as "no image".
    return null;
  }
}

export async function deleteLabelImage(wineId: string): Promise<void> {
  const rows = await db
    .select({ path: wines.labelImagePath })
    .from(wines)
    .where(eq(wines.id, wineId))
    .limit(1);
  const path = rows[0]?.path;
  if (path) {
    await unlink(join(resolve(imageDir()), path)).catch(() => undefined);
  }
  await db
    .update(wines)
    .set({ labelImagePath: null, labelImageMime: null, labelImageUpdatedAt: null })
    .where(eq(wines.id, wineId));
}
