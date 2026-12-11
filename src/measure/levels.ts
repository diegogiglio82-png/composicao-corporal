import { extremeRow } from './mask';
import type { Landmarks, Levels, Mask, Sex } from './types';

export const LM = {
  nose: 0, mouthL: 9, mouthR: 10, shoulderL: 11, shoulderR: 12,
  wristL: 15, wristR: 16, hipL: 23, hipR: 24, ankleL: 27, ankleR: 28,
} as const;

export function bodyAxis(lm: Landmarks): { shoulderY: number; hipY: number; mouthY: number; cx: number } {
  const shoulderY = (lm[LM.shoulderL].y + lm[LM.shoulderR].y) / 2;
  const hipY = (lm[LM.hipL].y + lm[LM.hipR].y) / 2;
  const mouthY = (lm[LM.mouthL].y + lm[LM.mouthR].y) / 2;
  const cx = (lm[LM.shoulderL].x + lm[LM.shoulderR].x + lm[LM.hipL].x + lm[LM.hipR].x) / 4;
  return { shoulderY, hipY, mouthY, cx };
}

export function findLevels(mask: Mask, lm: Landmarks, sex: Sex, waistRatio: number): Levels {
  const { shoulderY, hipY, mouthY, cx } = bodyAxis(lm);
  const T = hipY - shoulderY;
  const M = shoulderY - mouthY;

  const neckY = extremeRow(mask, mouthY + 0.35 * M, shoulderY - 0.15 * M, cx, 'min');
  const waistY = sex === 'M'
    ? shoulderY + waistRatio * T
    : extremeRow(mask, shoulderY + 0.55 * T, shoulderY + 0.85 * T, cx, 'min');
  const hipLevel = extremeRow(mask, hipY - 0.10 * T, hipY + 0.25 * T, cx, 'max');

  return { neckY, waistY, hipY: hipLevel };
}
