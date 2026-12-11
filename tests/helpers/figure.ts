import type { Landmarks, Mask } from '../../src/measure/types';
import { makeMask } from './masks';

export interface FigureOptions {
  width?: number;
  height?: number;
  /** Row of the narrowest torso point (waist); omit for a straight torso. */
  waistY?: number;
  /** How many px of half-width the waist loses at its narrowest point. */
  waistDip?: number;
}

/**
 * Synthetic "boneco": head, narrow neck (y 95-110), shoulders, torso,
 * wide hips (y 265-285) and legs, centered at x = width / 2.
 * Landmarks are coherent with it: mouthY=70, shoulderY=120, hipY=250.
 */
export function makeFigure(opts: FigureOptions = {}): { mask: Mask; landmarks: Landmarks } {
  const width = opts.width ?? 400;
  const height = opts.height ?? 400;
  const cx = width / 2;
  const { waistY, waistDip = 10 } = opts;

  const halfWidthAt = (y: number): number => {
    if (y >= 20 && y < 90) return 30; // head
    if (y >= 90 && y < 95) return 14; // neck base of head
    if (y >= 95 && y < 110) return 10; // narrowest neck
    if (y >= 110 && y < 115) return 14;
    if (y >= 115 && y < 135) return 60; // shoulders
    if (y >= 135 && y < 265) {
      if (waistY === undefined) return 45;
      return 45 - waistDip * Math.max(0, 1 - Math.abs(y - waistY) / 15);
    }
    if (y >= 265 && y < 285) return 60; // hips
    if (y >= 285 && y < 380) return 25; // legs
    return -1;
  };

  const mask = makeMask(width, height, (x, y) => {
    const hw = halfWidthAt(y);
    return hw >= 0 && Math.abs(x + 0.5 - cx) <= hw;
  });

  const landmarks: Landmarks = Array.from({ length: 33 }, () => ({ x: cx, y: 200, visibility: 1 }));
  const set = (i: number, x: number, y: number) => { landmarks[i] = { x, y, visibility: 1 }; };
  set(0, cx, 50); // nose
  set(9, cx - 5, 70); set(10, cx + 5, 70); // mouth
  set(11, cx - 55, 120); set(12, cx + 55, 120); // shoulders
  set(15, cx - 65, 230); set(16, cx + 65, 230); // wrists
  set(23, cx - 35, 250); set(24, cx + 35, 250); // hips
  set(27, cx - 15, 375); set(28, cx + 15, 375); // ankles
  return { mask, landmarks };
}
