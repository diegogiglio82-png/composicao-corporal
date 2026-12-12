const TARGET_HEIGHT = 2000;
const JPEG_QUALITY = 0.92;

export interface NormalizedPhoto { blob: Blob; bitmap: ImageBitmap; width: number; height: number }

/** Aplica orientação EXIF, redimensiona para 2000 px de altura (sem ampliar) e recodifica em JPEG 0.92. */
export async function normalizePhoto(file: Blob): Promise<NormalizedPhoto> {
  const src = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const height = Math.min(TARGET_HEIGHT, src.height);
  const width = Math.max(1, Math.round((src.width * height) / src.height));
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D indisponível');
  ctx.drawImage(src, 0, 0, width, height);
  src.close();
  const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: JPEG_QUALITY });
  const bitmap = await createImageBitmap(blob);
  return { blob, bitmap, width: bitmap.width, height: bitmap.height };
}
