import type { Landmarks, Mask } from '../../src/measure/types';
import { makeMask } from './masks';

export interface FigureOptions {
  width?: number;
  height?: number;
  /** Row of the narrowest torso point (waist); omit for a straight torso. */
  waistY?: number;
  /** How many px of half-width the waist loses at its narrowest point. */
  waistDip?: number;
  /** Rows over which the waist dip fades out on each side (default 15). */
  waistSpan?: number;
  /**
   * 'front' (default) or 'side' (profile: same rows, smaller depths, and
   * shoulders/hips/wrists landmarks overlapping near the body axis).
   */
  view?: 'front' | 'side';
}

/** Half-widths per region; same vertical layout for both views. */
const HALF_WIDTHS = {
  front: { head: 30, neckBase: 14, neck: 10, shoulders: 60, torso: 45, hips: 60, legs: 25 },
  side: { head: 25, neckBase: 13, neck: 9, shoulders: 30, torso: 30, hips: 38, legs: 20 },
} as const;

/**
 * Synthetic "boneco": head, narrow neck (y 95-110), shoulders, torso,
 * wide hips (y 265-285) and legs, centered at x = width / 2; silhouette
 * spans rows 20-379 (360 px). Landmarks are coherent with it:
 * mouthY=70, shoulderY=120, hipY=250.
 */
export function makeFigure(opts: FigureOptions = {}): { mask: Mask; landmarks: Landmarks } {
  const width = opts.width ?? 400;
  const height = opts.height ?? 400;
  const view = opts.view ?? 'front';
  const cx = width / 2;
  const { waistY, waistDip = 10, waistSpan = 15 } = opts;
  const hw = HALF_WIDTHS[view];

  const halfWidthAt = (y: number): number => {
    if (y >= 20 && y < 90) return hw.head;
    if (y >= 90 && y < 95) return hw.neckBase; // neck base of head
    if (y >= 95 && y < 110) return hw.neck; // narrowest neck
    if (y >= 110 && y < 115) return hw.neckBase;
    if (y >= 115 && y < 135) return hw.shoulders;
    if (y >= 135 && y < 265) {
      if (waistY === undefined) return hw.torso;
      return hw.torso - waistDip * Math.max(0, 1 - Math.abs(y - waistY) / waistSpan);
    }
    if (y >= 265 && y < 285) return hw.hips;
    if (y >= 285 && y < 380) return hw.legs;
    return -1;
  };

  const mask = makeMask(width, height, (x, y) => {
    const h = halfWidthAt(y);
    return h >= 0 && Math.abs(x + 0.5 - cx) <= h;
  });

  const landmarks: Landmarks = Array.from({ length: 33 }, () => ({ x: cx, y: 200, visibility: 1 }));
  const set = (i: number, x: number, y: number) => { landmarks[i] = { x, y, visibility: 1 }; };
  set(0, cx, 50); // nose
  set(9, cx - 5, 70); set(10, cx + 5, 70); // mouth
  if (view === 'front') {
    set(11, cx - 55, 120); set(12, cx + 55, 120); // shoulders
    set(15, cx - 65, 230); set(16, cx + 65, 230); // wrists
    set(23, cx - 35, 250); set(24, cx + 35, 250); // hips
    set(27, cx - 15, 375); set(28, cx + 15, 375); // ankles
  } else {
    set(11, cx - 5, 120); set(12, cx + 5, 120); // shoulders overlap in profile
    set(15, cx, 230); set(16, cx, 230); // wrists alongside the torso
    set(23, cx - 5, 250); set(24, cx + 5, 250); // hips
    set(27, cx - 3, 375); set(28, cx + 3, 375); // ankles
  }
  return { mask, landmarks };
}
