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

  it("'side' uses the more visible landmark of each pair instead of the average", () => {
    const { landmarks } = makeFigure({ view: 'side' });
    const lm = landmarks.map((l) => ({ ...l }));
    lm[LM.shoulderL] = { x: 190, y: 110, visibility: 0.2 }; // far side, hidden
    lm[LM.shoulderR] = { x: 210, y: 124, visibility: 0.9 };
    lm[LM.hipL] = { x: 196, y: 240, visibility: 0.9 };
    lm[LM.hipR] = { x: 230, y: 262, visibility: 0.3 };
    lm[LM.mouthL] = { x: 195, y: 60, visibility: 0.1 };
    lm[LM.mouthR] = { x: 205, y: 72, visibility: 0.8 };
    const a = bodyAxis(lm, 'side');
    expect(a.shoulderY).toBe(124);
    expect(a.hipY).toBe(240);
    expect(a.mouthY).toBe(72);
    expect(a.cx).toBe((210 + 196) / 2);
    // Front behaviour is unchanged: plain averages.
    const f = bodyAxis(lm);
    expect(f.shoulderY).toBe(117);
    expect(f.cx).toBe((190 + 210 + 196 + 230) / 4);
    expect(bodyAxis(lm, 'front')).toEqual(f);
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
