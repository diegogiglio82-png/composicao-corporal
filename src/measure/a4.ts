import type { Mask, Point, Quad } from './types';

export interface RGBAImage { width: number; height: number; data: Uint8ClampedArray }

const TARGET_HEIGHT = 480;
const MAX_CHROMA = 40;
const MIN_FILL = 0.85;
const RATIO = 1.414;
const RATIO_TOL = 0.12;
const MIN_AREA = 0.001;
const MAX_AREA = 0.08;
/** Colour pass: max RGB distance from a region's running mean colour. */
const REGION_TOLERANCE = 22;
/** Colour pass: accepted proportions of the refined sheet (A4 = 1.414; 4:3 = 1.333; 3:2 = 1.5). */
const REFINED_RATIO_MIN = 1.35;
const REFINED_RATIO_MAX = 1.47;
/** Minimum sheet-vs-wall colour distance for a meaningful refinement direction. */
const MIN_PROFILE_CONTRAST = 8;

/** Refinement: part of each edge sampled (skips the corners), scanlines per edge, minimum step. */
const EDGE_MARGIN = 0.15;
const MAX_SCANLINES = 40;
const MIN_EDGE_STEP = 6; // levels of the colour profile
const MIN_EDGE_POINTS = 6;
const MAX_RESIDUAL_PX = 1;

/**
 * Finds the A4 sheet outside the person mask, in two passes on a 480-px-tall copy:
 * 1. bright, low-saturation blobs (a white sheet, e.g. on dark backing);
 * 2. if none qualifies, regions of uniform colour (a cream or coloured sheet on a light wall,
 *    with the same brightness as the wall).
 * A blob qualifies when its bounding box is A4-shaped and well filled; the largest wins.
 * Its 4 edges are then refined with sub-pixel precision on the full-resolution image, along
 * the sheet-vs-wall colour direction. Returns [TL, TR, BR, BL] in original-image pixels,
 * where pixel (x, y) covers [x, x+1) × [y, y+1); if refinement fails, the coarse box.
 */
export function detectA4(img: RGBAImage, personMask?: Mask): Quad | null {
  const { width, height, data } = img;
  const dh = Math.min(TARGET_HEIGHT, height);
  const dw = Math.max(1, Math.round((width * dh) / height));
  const sx = width / dw;
  const sy = height / dh;

  // Box-average downscale.
  const n = dw * dh;
  const R = new Float32Array(n), G = new Float32Array(n), B = new Float32Array(n);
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
      const k = j * dw + i;
      R[k] = r / cnt; G[k] = g / cnt; B[k] = b / cnt;
    }
  }

  const person = new Uint8Array(n);
  if (personMask) {
    for (let j = 0; j < dh; j++) {
      const my = Math.min(personMask.height - 1, Math.floor(((j + 0.5) / dh) * personMask.height));
      for (let i = 0; i < dw; i++) {
        const mx = Math.min(personMask.width - 1, Math.floor(((i + 0.5) / dw) * personMask.width));
        person[j * dw + i] = personMask.data[my * personMask.width + mx];
      }
    }
  }

  const toBox = (b: Blob): Box => ({ left: b.x0 * sx, right: (b.x1 + 1) * sx, top: b.y0 * sy, bottom: (b.y1 + 1) * sy });
  const cell = Math.max(sx, sy);

  const bright = largestA4Blob(brightCandidates(R, G, B, person), dw, dh);
  if (bright) {
    const box = toBox(bright);
    return refineQuad(img, box, cell) ?? boxToQuad(box);
  }

  // Colour pass: the coarse region loses its mixed border cells, so its proportions are too
  // rough to tell an A4 from a 4:3 or 3:2 rectangle. Accept only a successful refinement whose
  // precise proportions are A4-like (pitch can shorten the vertical side by a few %).
  const region = largestUniformA4Region(R, G, B, person, dw, dh);
  if (!region) return null;
  const refined = refineQuad(img, toBox(region), cell);
  if (!refined) return null;
  const r = refinedRatio(refined);
  return r >= REFINED_RATIO_MIN && r <= REFINED_RATIO_MAX ? refined : null;
}

function refinedRatio(q: Quad): number {
  const d = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
  const horizontal = (d(q[0], q[1]) + d(q[3], q[2])) / 2;
  const vertical = (d(q[0], q[3]) + d(q[1], q[2])) / 2;
  return Math.max(horizontal, vertical) / Math.min(horizontal, vertical);
}

const lumOf = (r: number, g: number, b: number) => 0.299 * r + 0.587 * g + 0.114 * b;

/** Pass 1: brighter than mean + 1σ of the image luminance and low chroma. */
function brightCandidates(R: Float32Array, G: Float32Array, B: Float32Array, person: Uint8Array): Uint8Array {
  const n = R.length;
  const lum = new Float32Array(n);
  let sum = 0;
  for (let k = 0; k < n; k++) { lum[k] = lumOf(R[k], G[k], B[k]); sum += lum[k]; }
  const mean = sum / n;
  let varSum = 0;
  for (let k = 0; k < n; k++) varSum += (lum[k] - mean) ** 2;
  const threshold = mean + Math.sqrt(varSum / n);
  const cand = new Uint8Array(n);
  for (let k = 0; k < n; k++) {
    const chroma = Math.max(R[k], G[k], B[k]) - Math.min(R[k], G[k], B[k]);
    if (lum[k] > threshold && chroma < MAX_CHROMA && !person[k]) cand[k] = 1;
  }
  return cand;
}

/**
 * Pass 2: uniform-colour regions. Region growing over 4-neighbours, accepting a pixel when its
 * colour is within REGION_TOLERANCE (RGB distance) of the region's running mean; person pixels
 * are barriers. A cream sheet on a white wall of equal brightness becomes its own region.
 * Returns the largest region that passes the A4 shape filters (tighter ratio) and does not
 * touch the image border (ceiling, floor and wall areas cut by the frame).
 */
function largestUniformA4Region(
  R: Float32Array, G: Float32Array, B: Float32Array, person: Uint8Array, dw: number, dh: number,
): Blob | null {
  const n = dw * dh;
  const visited = new Uint8Array(n);
  const queue = new Int32Array(n);
  let best: Blob | null = null;
  for (let start = 0; start < n; start++) {
    if (visited[start] || person[start]) continue;
    let head = 0, tail = 0;
    queue[tail++] = start;
    visited[start] = 1;
    let sr = R[start], sg = G[start], sb = B[start], cnt = 1;
    let minX = dw, maxX = -1, minY = dh, maxY = -1;
    while (head < tail) {
      const k = queue[head++];
      const x = k % dw;
      const y = (k - x) / dw;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      const mr = sr / cnt, mg = sg / cnt, mb = sb / cnt;
      const tryAdd = (q: number) => {
        if (visited[q] || person[q]) return;
        if (Math.hypot(R[q] - mr, G[q] - mg, B[q] - mb) >= REGION_TOLERANCE) return;
        visited[q] = 1;
        queue[tail++] = q;
        sr += R[q]; sg += G[q]; sb += B[q]; cnt++;
      };
      if (x > 0) tryAdd(k - 1);
      if (x < dw - 1) tryAdd(k + 1);
      if (y > 0) tryAdd(k - dw);
      if (y < dh - 1) tryAdd(k + dw);
    }
    const blob = { x0: minX, y0: minY, x1: maxX, y1: maxY, area: cnt };
    const touchesBorder = minX === 0 || minY === 0 || maxX === dw - 1 || maxY === dh - 1;
    if (!touchesBorder && isA4Blob(blob, n) && (!best || cnt > best.area)) best = blob;
  }
  return best;
}

interface Blob { x0: number; y0: number; x1: number; y1: number; area: number }

/** Bounding box A4-shaped, well filled and of plausible size (fraction of the n cells). */
function isA4Blob(b: Blob, n: number): boolean {
  const bw = b.x1 - b.x0 + 1;
  const bh = b.y1 - b.y0 + 1;
  const ratio = Math.max(bw, bh) / Math.min(bw, bh);
  const areaFrac = b.area / n;
  return b.area / (bw * bh) >= MIN_FILL && Math.abs(ratio - RATIO) <= RATIO_TOL
    && areaFrac >= MIN_AREA && areaFrac <= MAX_AREA;
}

/** Largest 4-connected blob of candidate cells that passes the A4 shape filters. */
function largestA4Blob(cand: Uint8Array, dw: number, dh: number): Blob | null {
  const n = dw * dh;
  const visited = new Uint8Array(n);
  const stack = new Int32Array(n);
  let best: Blob | null = null;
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
    const blob = { x0: minX, y0: minY, x1: maxX, y1: maxY, area };
    if (isA4Blob(blob, n) && (!best || area > best.area)) best = blob;
  }
  return best;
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

/** Scalar image used for edge refinement: projection of the colour on the wall→sheet direction. */
type Profile = (x: number, y: number) => number;

function meanColour(img: RGBAImage, x0: number, y0: number, x1: number, y1: number, skip?: Box): number[] | null {
  const c = [0, 0, 0];
  let cnt = 0;
  const xa = Math.max(0, Math.floor(x0)), xb = Math.min(img.width, Math.ceil(x1));
  const ya = Math.max(0, Math.floor(y0)), yb = Math.min(img.height, Math.ceil(y1));
  const step = Math.max(1, Math.floor(Math.min(xb - xa, yb - ya) / 40));
  for (let y = ya; y < yb; y += step) {
    for (let x = xa; x < xb; x += step) {
      if (skip && x >= skip.left && x < skip.right && y >= skip.top && y < skip.bottom) continue;
      const p = (y * img.width + x) * 4;
      c[0] += img.data[p]; c[1] += img.data[p + 1]; c[2] += img.data[p + 2];
      cnt++;
    }
  }
  return cnt ? c.map((v) => v / cnt) : null;
}

/**
 * Projection on the unit vector from the wall colour (ring around the box) to the sheet colour
 * (box interior): the sheet reads high, the wall low, whether they differ in brightness or hue.
 */
function colourProfile(img: RGBAImage, box: Box): Profile | null {
  const bw = box.right - box.left, bh = box.bottom - box.top;
  const sheet = meanColour(img, box.left + 0.25 * bw, box.top + 0.25 * bh, box.right - 0.25 * bw, box.bottom - 0.25 * bh);
  const ring = 0.3 * Math.min(bw, bh);
  const wall = meanColour(img, box.left - ring, box.top - ring, box.right + ring, box.bottom + ring,
    { left: box.left - 2, right: box.right + 2, top: box.top - 2, bottom: box.bottom + 2 });
  if (!sheet || !wall) return null;
  const d = sheet.map((v, i) => v - wall[i]);
  const len = Math.hypot(d[0], d[1], d[2]);
  if (len < MIN_PROFILE_CONTRAST) return null;
  const u = d.map((v) => v / len);
  return (x, y) => {
    const p = (y * img.width + x) * 4;
    return u[0] * img.data[p] + u[1] * img.data[p + 1] + u[2] * img.data[p + 2];
  };
}

/**
 * Sub-pixel position of the sheet edge along one scanline. `horizontal` edges (top/bottom)
 * are crossed by vertical scanlines at column `along`; `dir` = +1 when the sheet lies towards
 * increasing coordinates (top, left), -1 otherwise. Searches [pos - win, pos + win] for the
 * strongest dark→bright step going inwards, then interpolates its peak with a parabola.
 */
function edgeCrossing(
  img: RGBAImage, profile: Profile, horizontal: boolean, along: number, pos: number, win: number, dir: 1 | -1,
): number | null {
  const size = horizontal ? img.height : img.width;
  const lo = Math.max(0, Math.floor(pos - win));
  const hi = Math.min(size - 1, Math.ceil(pos + win));
  if (hi - lo < 3) return null;
  const lum = (k: number) => (horizontal ? profile(along, k) : profile(k, along));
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
  img: RGBAImage, profile: Profile, horizontal: boolean, pos: number, dir: 1 | -1, alongFrom: number, alongTo: number, win: number,
): EdgeLine | null {
  const len = alongTo - alongFrom;
  const start = Math.ceil(alongFrom + EDGE_MARGIN * len);
  const end = Math.floor(alongTo - EDGE_MARGIN * len);
  const limit = (horizontal ? img.width : img.height) - 1;
  const step = Math.max(1, Math.floor((end - start) / MAX_SCANLINES));
  const pts: { a: number; p: number }[] = [];
  for (let a = Math.max(0, start); a <= Math.min(limit, end); a += step) {
    const p = edgeCrossing(img, profile, horizontal, a, pos, win, dir);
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
  const profile = colourProfile(img, box);
  if (!profile) return null;
  const top = refineEdge(img, profile, true, box.top, 1, box.left, box.right, winH);
  const bottom = refineEdge(img, profile, true, box.bottom, -1, box.left, box.right, winH);
  const left = refineEdge(img, profile, false, box.left, 1, box.top, box.bottom, winV);
  const right = refineEdge(img, profile, false, box.right, -1, box.top, box.bottom, winV);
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
