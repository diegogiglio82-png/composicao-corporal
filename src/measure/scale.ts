import { A4_LONG_CM, A4_SHORT_CM, type Mask, type Quad, type Setup } from './types';
import { silhouetteExtent } from './mask';

const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

/** Mean of the two long sides and of the two short sides (orientation-independent). */
export function quadSidesPx(q: Quad): { longPx: number; shortPx: number } {
  const [tl, tr, br, bl] = q;
  const horizontal = (dist(tl, tr) + dist(bl, br)) / 2;
  const vertical = (dist(tl, bl) + dist(tr, br)) / 2;
  return { longPx: Math.max(horizontal, vertical), shortPx: Math.min(horizontal, vertical) };
}

/** cm per pixel on the wall plane, from the A4 sheet. */
export function cmPerPxWall(q: Quad): number {
  const { longPx, shortPx } = quadSidesPx(q);
  return (A4_LONG_CM / longPx + A4_SHORT_CM / shortPx) / 2;
}

/** cm per pixel at the body plane (closer to the camera than the wall). */
export function bodyScale(cmPerPxAtWall: number, setup: Setup): number {
  const { cameraToWallCm, heelsToWallCm, bodyOffsetCm } = setup;
  return (cmPerPxAtWall * (cameraToWallCm - heelsToWallCm - bodyOffsetCm)) / cameraToWallCm;
}

export function estimatedHeightCm(mask: Mask, cmPerPx: number): number | null {
  const extent = silhouetteExtent(mask);
  if (!extent) return null;
  return (extent.bottom - extent.top + 1) * cmPerPx;
}
