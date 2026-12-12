import exifr from 'exifr';
import type { ExifInfo } from '../store/db';

const EMPTY: ExifInfo = { model: null, focalLength: null, width: 0, height: 0 };
const TAGS = ['Model', 'FocalLength', 'ExifImageWidth', 'ExifImageHeight', 'PixelXDimension', 'PixelYDimension'];

function num(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/**
 * Lê o EXIF do arquivo ORIGINAL importado (a normalização para 2000 px remove o EXIF,
 * então esta função deve rodar antes dela). Nunca lança: em qualquer erro devolve tudo null/0.
 */
export async function readExif(file: Blob): Promise<ExifInfo> {
  try {
    const t = (await exifr.parse(file, TAGS)) as Record<string, unknown> | undefined;
    if (!t) return { ...EMPTY };
    return {
      model: typeof t.Model === 'string' && t.Model.trim() ? t.Model.trim() : null,
      focalLength: num(t.FocalLength),
      width: num(t.ExifImageWidth) ?? num(t.PixelXDimension) ?? 0,
      height: num(t.ExifImageHeight) ?? num(t.PixelYDimension) ?? 0,
    };
  } catch {
    return { ...EMPTY };
  }
}

/** true se modelo difere, focal difere > 0,05 mm ou max(largura, altura) difere > 2%. Null/0 não contam. */
export function exifChanged(ref: ExifInfo, cur: ExifInfo): boolean {
  if (ref.model !== null && cur.model !== null && ref.model !== cur.model) return true;
  if (ref.focalLength !== null && cur.focalLength !== null
    && Math.abs(ref.focalLength - cur.focalLength) > 0.05) return true;
  const a = Math.max(ref.width, ref.height);
  const b = Math.max(cur.width, cur.height);
  if (a > 0 && b > 0 && Math.abs(a - b) / a > 0.02) return true;
  return false;
}
