import type { Mask, Quad } from './types';

export interface RGBAImage { width: number; height: number; data: Uint8ClampedArray }

const TARGET_HEIGHT = 480;
const MAX_CHROMA = 40;
const MIN_FILL = 0.85;
const RATIO = 1.414;
const RATIO_TOL = 0.12;
const MIN_AREA = 0.001;
const MAX_AREA = 0.08;

/**
 * Finds the A4 sheet: the largest bright, low-saturation connected blob outside
 * the person mask whose bounding box is A4-shaped and well filled. Returns the
 * bounding-box corners [TL, TR, BR, BL] in original-image pixels (inclusive).
 */
export function detectA4(img: RGBAImage, personMask?: Mask): Quad | null {
  const { width, height, data } = img;
  const dh = Math.min(TARGET_HEIGHT, height);
  const dw = Math.max(1, Math.round((width * dh) / height));
  const sx = width / dw;
  const sy = height / dh;

  // Box-average downscale to luminance + chroma.
  const n = dw * dh;
  const lum = new Float32Array(n);
  const chroma = new Float32Array(n);
  for (let j = 0; j < dh; j++) {
    const y0 = Math.floor(j * sy);
    const y1 = Math.max(y0 + 1, Math.floor((j + 1) * sy));
    for (let i = 0; i < dw; i++) {
      const x0 = Math.floor(i * sx);
      const x1 = Math.max(x0 + 1, Math.floor((i + 1) * sx));
      let r = 0, g = 0, b = 0;
      for (let y = y0; y < y1; y++) {
        let p = (y * width + x0) * 4;
        for (let x = x0; x < x1; x++, p += 4) { r += data[p]; g += data[p + 1]; b += data[p + 2]; }
      }
      const cnt = (y1 - y0) * (x1 - x0);
      r /= cnt; g /= cnt; b /= cnt;
      const k = j * dw + i;
      lum[k] = 0.299 * r + 0.587 * g + 0.114 * b;
      chroma[k] = Math.max(r, g, b) - Math.min(r, g, b);
    }
  }

  let sum = 0;
  for (let k = 0; k < n; k++) sum += lum[k];
  const mean = sum / n;
  let varSum = 0;
  for (let k = 0; k < n; k++) varSum += (lum[k] - mean) ** 2;
  const threshold = mean + Math.sqrt(varSum / n);

  const cand = new Uint8Array(n);
  for (let j = 0; j < dh; j++) {
    for (let i = 0; i < dw; i++) {
      const k = j * dw + i;
      if (lum[k] <= threshold || chroma[k] >= MAX_CHROMA) continue;
      if (personMask) {
        const mx = Math.min(personMask.width - 1, Math.floor(((i + 0.5) / dw) * personMask.width));
        const my = Math.min(personMask.height - 1, Math.floor(((j + 0.5) / dh) * personMask.height));
        if (personMask.data[my * personMask.width + mx]) continue;
      }
      cand[k] = 1;
    }
  }

  // Iterative connected components (4-neighbourhood).
  const visited = new Uint8Array(n);
  const stack = new Int32Array(n);
  let best: { x0: number; y0: number; x1: number; y1: number; area: number } | null = null;
  for (let start = 0; start < n; start++) {
    if (!cand[start] || visited[start]) continue;
    let sp = 0;
    stack[sp++] = start;
    visited[start] = 1;
    let area = 0;
    let minX = dw, maxX = -1, minY = dh, maxY = -1;
    while (sp > 0) {
      const k = stack[--sp];
      const x = k % dw;
      const y = (k - x) / dw;
      area++;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (x > 0 && cand[k - 1] && !visited[k - 1]) { visited[k - 1] = 1; stack[sp++] = k - 1; }
      if (x < dw - 1 && cand[k + 1] && !visited[k + 1]) { visited[k + 1] = 1; stack[sp++] = k + 1; }
      if (y > 0 && cand[k - dw] && !visited[k - dw]) { visited[k - dw] = 1; stack[sp++] = k - dw; }
      if (y < dh - 1 && cand[k + dw] && !visited[k + dw]) { visited[k + dw] = 1; stack[sp++] = k + dw; }
    }
    const bw = maxX - minX + 1;
    const bh = maxY - minY + 1;
    const ratio = Math.max(bw, bh) / Math.min(bw, bh);
    const areaFrac = area / n;
    if (
      area / (bw * bh) >= MIN_FILL &&
      Math.abs(ratio - RATIO) <= RATIO_TOL &&
      areaFrac >= MIN_AREA && areaFrac <= MAX_AREA &&
      (!best || area > best.area)
    ) {
      best = { x0: minX, y0: minY, x1: maxX, y1: maxY, area };
    }
  }
  if (!best) return null;

  const left = best.x0 * sx;
  const right = (best.x1 + 1) * sx - 1;
  const top = best.y0 * sy;
  const bottom = (best.y1 + 1) * sy - 1;
  return [
    { x: left, y: top },
    { x: right, y: top },
    { x: right, y: bottom },
    { x: left, y: bottom },
  ];
}
