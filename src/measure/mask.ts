import type { Mask } from './types';

export interface Run { left: number; right: number; width: number }

/** Contiguous run of person pixels on row y that contains column cx; null if none. */
export function runAt(mask: Mask, y: number, cx: number): Run | null {
  const row = Math.round(y);
  const col = Math.round(cx);
  if (row < 0 || row >= mask.height || col < 0 || col >= mask.width) return null;
  const base = row * mask.width;
  if (!mask.data[base + col]) return null;
  let left = col;
  while (left > 0 && mask.data[base + left - 1]) left--;
  let right = col;
  while (right < mask.width - 1 && mask.data[base + right + 1]) right++;
  return { left, right, width: right - left + 1 };
}

/** Run widths for each row in [yCenter-halfBandPx, yCenter+halfBandPx], clamped to the image, skipping nulls. */
export function bandWidths(mask: Mask, yCenter: number, halfBandPx: number, cx: number): number[] {
  const from = Math.max(0, Math.round(yCenter - halfBandPx));
  const to = Math.min(mask.height - 1, Math.round(yCenter + halfBandPx));
  const widths: number[] = [];
  for (let y = from; y <= to; y++) {
    const run = runAt(mask, y, cx);
    if (run) widths.push(run.width);
  }
  return widths;
}

export function median(values: number[]): number {
  if (values.length === 0) throw new Error('median of empty array');
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Row in [y0, y1] with the smallest/largest run width, using a 5-row moving
 * average (rows without a run are skipped) to avoid picking noise. When the
 * extreme is tied over consecutive rows (a plateau), returns the plateau's
 * centre row (lower one for an even count).
 */
export function extremeRow(mask: Mask, y0: number, y1: number, cx: number, mode: 'min' | 'max'): number {
  const from = Math.max(0, Math.round(Math.min(y0, y1)));
  const to = Math.min(mask.height - 1, Math.round(Math.max(y0, y1)));
  let bestRow = -1;
  let bestEnd = -1; // last row of the tied run that starts at bestRow
  let bestValue = 0;
  for (let y = from; y <= to; y++) {
    let sum = 0;
    let n = 0;
    for (let k = y - 2; k <= y + 2; k++) {
      const run = runAt(mask, k, cx);
      if (run) { sum += run.width; n++; }
    }
    if (n === 0) continue;
    const avg = sum / n;
    if (bestRow < 0 || (mode === 'min' ? avg < bestValue : avg > bestValue)) {
      bestRow = y;
      bestEnd = y;
      bestValue = avg;
    } else if (avg === bestValue && bestEnd === y - 1) {
      bestEnd = y;
    }
  }
  if (bestRow < 0) throw new Error('extremeRow: no person pixels in range');
  return Math.floor((bestRow + bestEnd) / 2);
}

export function silhouetteExtent(mask: Mask): { top: number; bottom: number } | null {
  let top = -1;
  let bottom = -1;
  for (let y = 0; y < mask.height; y++) {
    const base = y * mask.width;
    for (let x = 0; x < mask.width; x++) {
      if (mask.data[base + x]) {
        if (top < 0) top = y;
        bottom = y;
        break;
      }
    }
  }
  return top < 0 ? null : { top, bottom };
}
