import { extremeRow } from './mask';
import type { Landmark, Landmarks, Levels, Mask, Sex } from './types';

export const LM = {
  nose: 0, mouthL: 9, mouthR: 10, shoulderL: 11, shoulderR: 12,
  wristL: 15, wristR: 16, hipL: 23, hipR: 24, ankleL: 27, ankleR: 28,
} as const;

/** The more visible landmark of a left/right pair (left on ties). */
export function moreVisible(a: Landmark, b: Landmark): Landmark {
  return b.visibility > a.visibility ? b : a;
}

/**
 * Vertical reference lines and horizontal centre of the body. Front/back: averages of the
 * left/right pairs. Side ('side'): the far side is often hidden or badly estimated, so each
 * pair contributes only its more visible landmark.
 */
export function bodyAxis(
  lm: Landmarks, view: 'front' | 'side' = 'front',
): { shoulderY: number; hipY: number; mouthY: number; cx: number } {
  if (view === 'side') {
    const shoulder = moreVisible(lm[LM.shoulderL], lm[LM.shoulderR]);
    const hip = moreVisible(lm[LM.hipL], lm[LM.hipR]);
    const mouth = moreVisible(lm[LM.mouthL], lm[LM.mouthR]);
    return { shoulderY: shoulder.y, hipY: hip.y, mouthY: mouth.y, cx: (shoulder.x + hip.x) / 2 };
  }
  const shoulderY = (lm[LM.shoulderL].y + lm[LM.shoulderR].y) / 2;
  const hipY = (lm[LM.hipL].y + lm[LM.hipR].y) / 2;
  const mouthY = (lm[LM.mouthL].y + lm[LM.mouthR].y) / 2;
  const cx = (lm[LM.shoulderL].x + lm[LM.shoulderR].x + lm[LM.hipL].x + lm[LM.hipR].x) / 4;
  return { shoulderY, hipY, mouthY, cx };
}

export function findLevels(
  mask: Mask, lm: Landmarks, sex: Sex, waistRatio: number, view: 'front' | 'side' = 'front',
): Levels {
  const { shoulderY, hipY, mouthY, cx } = bodyAxis(lm, view);
  const T = hipY - shoulderY;
  const M = shoulderY - mouthY;

  const neckY = extremeRow(mask, mouthY + 0.35 * M, shoulderY - 0.15 * M, cx, 'min');
  const waistY = sex === 'M'
    ? shoulderY + waistRatio * T
    : extremeRow(mask, shoulderY + 0.55 * T, shoulderY + 0.85 * T, cx, 'min');
  const hipLevel = extremeRow(mask, hipY - 0.10 * T, hipY + 0.25 * T, cx, 'max');

  return { neckY, waistY, hipY: hipLevel };
}
