import { describe, expect, it } from 'vitest';
import { bodyAxis, findLevels, LM } from '../../src/measure/levels';
import { makeFigure } from '../helpers/figure';

describe('bodyAxis', () => {
  it('averages landmark pairs', () => {
    const { landmarks } = makeFigure();
    const a = bodyAxis(landmarks);
    expect(a.mouthY).toBe(70);
    expect(a.shoulderY).toBe(120);
    expect(a.hipY).toBe(250);
    expect(a.cx).toBe(200);
    expect(LM.hipL).toBe(23);
  });
});

describe('findLevels', () => {
  it('male: waist from ratio, neck and hip from silhouette', () => {
    const { mask, landmarks } = makeFigure();
    const l = findLevels(mask, landmarks, 'M', 0.78);
    expect(Math.abs(l.waistY - (120 + 0.78 * 130))).toBeLessThanOrEqual(0.5);
    expect(l.neckY).toBeGreaterThanOrEqual(95);
    expect(l.neckY).toBeLessThanOrEqual(110);
    expect(l.hipY).toBeGreaterThanOrEqual(265);
    expect(l.hipY).toBeLessThanOrEqual(285);
  });

  it('female: waist at narrowest torso row', () => {
    const { mask, landmarks } = makeFigure({ waistY: 210 });
    const l = findLevels(mask, landmarks, 'F', 0.78);
    expect(l.waistY).toBeGreaterThanOrEqual(207);
    expect(l.waistY).toBeLessThanOrEqual(213);
  });
});
