import type { Mask, Point, Quad } from './types';

export interface RGBAImage { width: number; height: number; data: Uint8ClampedArray }

const TARGET_HEIGHT = 480;
const MAX_CHROMA = 40;
const MIN_FILL = 0.85;
const RATIO = 1.414;
const RATIO_TOL = 0.12;
const MIN_AREA = 0.001;
const MAX_AREA = 0.08;

/** Refinement: part of each edge sampled (skips the corners), scanlines per edge, minimum step. */
const EDGE_MARGIN = 0.15;
const MAX_SCANLINES = 40;
const MIN_EDGE_STEP = 15; // luminance levels
const MIN_EDGE_POINTS = 6;
const MAX_RESIDUAL_PX = 1;

/**
 * Finds the A4 sheet: the largest bright, low-saturation connected blob outside
 * the person mask whose bounding box is A4-shaped and well filled (coarse search on a
 * 480-px-tall copy), then refines its 4 edges with sub-pixel precision on the
 * full-resolution image. Returns the corners [TL, TR, BR, BL] in original-image pixels,
 * where pixel (x, y) covers [x, x+1) × [y, y+1). If refinement fails, returns the coarse
 * bounding box (inclusive pixel indices).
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

  const box = { left: best.x0 * sx, right: (best.x1 + 1) * sx, top: best.y0 * sy, bottom: (best.y1 + 1) * sy };
  const refined = refineQuad(img, box, Math.max(sx, sy));
  if (refined) return refined;

  return boxToQuad(box);
}

/**
 * Cantos da caixa grossa em coordenadas contínuas (bordas reais do retângulo), a mesma
 * convenção do quadrilátero refinado e dos cantos marcados à mão: lado = right − left.
 */
export function boxToQuad(box: Box): Quad {
  return [
    { x: box.left, y: box.top },
    { x: box.right, y: box.top },
    { x: box.right, y: box.bottom },
    { x: box.left, y: box.bottom },
  ];
}

export interface Box { left: number; right: number; top: number; bottom: number }
/** Line `perp = c0 + c1 * along` (y = f(x) for top/bottom edges, x = f(y) for left/right). */
interface EdgeLine { c0: number; c1: number }

function luminance(img: RGBAImage, x: number, y: number): number {
  const p = (y * img.width + x) * 4;
  return 0.299 * img.data[p] + 0.587 * img.data[p + 1] + 0.114 * img.data[p + 2];
}

/**
 * Sub-pixel position of the sheet edge along one scanline. `horizontal` edges (top/bottom)
 * are crossed by vertical scanlines at column `along`; `dir` = +1 when the sheet lies towards
 * increasing coordinates (top, left), -1 otherwise. Searches [pos - win, pos + win] for the
 * strongest dark→bright step going inwards, then interpolates its peak with a parabola.
 */
function edgeCrossing(
  img: RGBAImage, horizontal: boolean, along: number, pos: number, win: number, dir: 1 | -1,
): number | null {
  const size = horizontal ? img.height : img.width;
  const lo = Math.max(0, Math.floor(pos - win));
  const hi = Math.min(size - 1, Math.ceil(pos + win));
  if (hi - lo < 3) return null;
  const lum = (k: number) => (horizontal ? luminance(img, along, k) : luminance(img, k, along));
  // g[k - lo]: inward step across the boundary between pixels k and k+1 (located at k + 1).
  const g = new Float32Array(hi - lo);
  let prev = lum(lo);
  let bestK = -1;
  for (let k = lo; k < hi; k++) {
    const next = lum(k + 1);
    g[k - lo] = dir * (next - prev);
    if (bestK < 0 || g[k - lo] > g[bestK - lo]) bestK = k;
    prev = next;
  }
  const g0 = g[bestK - lo];
  if (g0 < MIN_EDGE_STEP) return null;
  const gm = bestK > lo ? g[bestK - lo - 1] : g0;
  const gp = bestK < hi - 1 ? g[bestK - lo + 1] : g0;
  const denom = gm - 2 * g0 + gp;
  const offset = denom < 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (gm - gp)) / denom)) : 0;
  return bestK + 1 + offset;
}

/** Least-squares line through the points, dropping points more than MAX_RESIDUAL_PX away once. */
function fitEdgeLine(pts: { a: number; p: number }[]): EdgeLine | null {
  const fit = (list: { a: number; p: number }[]): EdgeLine | null => {
    const n = list.length;
    if (n < MIN_EDGE_POINTS) return null;
    let sa = 0, sp = 0, saa = 0, sap = 0;
    for (const { a, p } of list) { sa += a; sp += p; saa += a * a; sap += a * p; }
    const den = n * saa - sa * sa;
    if (den === 0) return null;
    const c1 = (n * sap - sa * sp) / den;
    return { c0: (sp - c1 * sa) / n, c1 };
  };
  const first = fit(pts);
  if (!first) return null;
  const residual = (q: { a: number; p: number }) => Math.abs(q.p - (first.c0 + first.c1 * q.a));
  const sorted = pts.map(residual).sort((x, y) => x - y);
  const medianResidual = sorted[Math.floor(sorted.length / 2)];
  const kept = pts.filter((q) => residual(q) <= Math.max(MAX_RESIDUAL_PX, 3 * medianResidual));
  if (kept.length < pts.length / 2) return null;
  return fit(kept);
}

/** Fits one edge from scanlines spread over its central part. */
function refineEdge(
  img: RGBAImage, horizontal: boolean, pos: number, dir: 1 | -1, alongFrom: number, alongTo: number, win: number,
): EdgeLine | null {
  const len = alongTo - alongFrom;
  const start = Math.ceil(alongFrom + EDGE_MARGIN * len);
  const end = Math.floor(alongTo - EDGE_MARGIN * len);
  const limit = (horizontal ? img.width : img.height) - 1;
  const step = Math.max(1, Math.floor((end - start) / MAX_SCANLINES));
  const pts: { a: number; p: number }[] = [];
  for (let a = Math.max(0, start); a <= Math.min(limit, end); a += step) {
    const p = edgeCrossing(img, horizontal, a, pos, win, dir);
    if (p !== null) pts.push({ a: a + 0.5, p }); // scanline runs through the pixel centre
  }
  return fitEdgeLine(pts);
}

/** Intersection of a top/bottom line (y = f(x)) with a left/right line (x = f(y)). */
function intersect(hLine: EdgeLine, vLine: EdgeLine): Point | null {
  const den = 1 - hLine.c1 * vLine.c1;
  if (Math.abs(den) < 1e-9) return null;
  const x = (vLine.c0 + vLine.c1 * hLine.c0) / den;
  return { x, y: hLine.c0 + hLine.c1 * x };
}

/**
 * Refines the coarse bounding box (continuous coordinates) on the full-resolution image:
 * one line per edge from sub-pixel gradient peaks, corners at the intersections.
 * Returns null when any edge fails or the result is not A4-shaped.
 */
function refineQuad(img: RGBAImage, box: Box, cell: number): Quad | null {
  const bw = box.right - box.left;
  const bh = box.bottom - box.top;
  // Coarse edges are off by up to ~1 cell; a tilted sheet adds a few % of the edge length.
  const winH = Math.min(bh / 2, 2 * cell + 0.1 * bw + 2);
  const winV = Math.min(bw / 2, 2 * cell + 0.1 * bh + 2);
  const top = refineEdge(img, true, box.top, 1, box.left, box.right, winH);
  const bottom = refineEdge(img, true, box.bottom, -1, box.left, box.right, winH);
  const left = refineEdge(img, false, box.left, 1, box.top, box.bottom, winV);
  const right = refineEdge(img, false, box.right, -1, box.top, box.bottom, winV);
  if (!top || !bottom || !left || !right) return null;
  const tl = intersect(top, left);
  const tr = intersect(top, right);
  const br = intersect(bottom, right);
  const bl = intersect(bottom, left);
  if (!tl || !tr || !br || !bl) return null;
  const quad: Quad = [tl, tr, br, bl];

  // Sanity: corners near the coarse box, A4 proportions.
  const slack = 2 * cell + 2;
  const nearBox = quad.every((p) =>
    p.x >= box.left - slack && p.x <= box.right + slack && p.y >= box.top - slack && p.y <= box.bottom + slack);
  const d = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
  const horizontalSide = (d(tl, tr) + d(bl, br)) / 2;
  const verticalSide = (d(tl, bl) + d(tr, br)) / 2;
  const ratio = Math.max(horizontalSide, verticalSide) / Math.min(horizontalSide, verticalSide);
  if (!nearBox || !(Math.abs(ratio - RATIO) <= RATIO_TOL)) return null;
  return quad;
}
