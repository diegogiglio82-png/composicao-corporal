import { describe, expect, it } from 'vitest';
import { measurePhoto, type PhotoContext, type PhotoInput } from '../../src/measure/photo';
import { LM } from '../../src/measure/levels';
import { DEFAULT_SETUP, type Quad } from '../../src/measure/types';
import { makeFigure, type FigureOptions } from '../helpers/figure';

/** Axis-aligned A4 quad (portrait) placed away from the figure. */
const a4Quad = (shortPx: number, longPx: number): Quad => [
  { x: 300, y: 20 }, { x: 300 + shortPx, y: 20 },
  { x: 300 + shortPx, y: 20 + longPx }, { x: 300, y: 20 + longPx },
];

// 70x99 px A4 -> 0.3 cm/px at the wall; body plane is closer to the camera.
const A4 = a4Quad(70, 99);
const WALL_CM_PER_PX = 0.3;
const { cameraToWallCm, heelsToWallCm, bodyOffsetCm } = DEFAULT_SETUP;
const BODY_CM_PER_PX = (WALL_CM_PER_PX * (cameraToWallCm - heelsToWallCm - bodyOffsetCm)) / cameraToWallCm;
const FIGURE_HEIGHT_PX = 360; // rows 20..379
const HEIGHT_CM = FIGURE_HEIGHT_PX * BODY_CM_PER_PX;

// A4 sized so the body plane is exactly 0.1 cm/px (half-band of 5 px).
const REALISTIC_WALL = (0.1 * cameraToWallCm) / (cameraToWallCm - heelsToWallCm - bodyOffsetCm);
const REALISTIC_A4 = a4Quad(21.0 / REALISTIC_WALL, 29.7 / REALISTIC_WALL);
const REALISTIC_HEIGHT_CM = FIGURE_HEIGHT_PX * 0.1;

const ctx = (over: Partial<PhotoContext> = {}): PhotoContext => ({
  sex: 'M', heightCm: HEIGHT_CM, setup: DEFAULT_SETUP, waistRatio: 0.78,
  referenceA4LongPx: null, travel: false, ...over,
});

const photo = (fig: FigureOptions = {}, over: Partial<PhotoInput> = {}): PhotoInput => {
  const { mask, landmarks } = makeFigure(fig);
  return {
    photoId: 'p1', view: fig.view ?? 'front', mask, landmarks, a4: A4, phoneTiltDeg: 0, ...over,
  };
};

describe('measurePhoto — front', () => {
  it('valid front photo: widths = synthetic px widths × body scale', () => {
    // Waist dip centred on the male waist level (120 + 0.78 * 130 = 221.4):
    // 70 px there vs 90 px for the rest of the torso.
    const m = measurePhoto(photo({ waistY: 221, waistDip: 10, waistSpan: 60 }), ctx());
    expect(m.flags).toEqual([]);
    expect(m.valid).toBe(true);
    expect(m.photoId).toBe('p1');
    expect(m.view).toBe('front');
    expect(m.cmPerPx).toBeCloseTo(BODY_CM_PER_PX, 9);
    expect(m.levels).not.toBeNull();
    const expectedWaist = 70 * BODY_CM_PER_PX;
    expect(Math.abs(m.waistCm! / expectedWaist - 1)).toBeLessThanOrEqual(0.01);
    expect(m.neckCm).toBeCloseTo(20 * BODY_CM_PER_PX, 6);
    expect(m.hipCm).toBeCloseTo(120 * BODY_CM_PER_PX, 6);
  });

  it('ankle with visibility 0.2 -> no_person, invalid, measures null', () => {
    const p = photo();
    p.landmarks[LM.ankleL] = { ...p.landmarks[LM.ankleL], visibility: 0.2 };
    const m = measurePhoto(p, ctx());
    expect(m.flags).toContain('no_person');
    expect(m.valid).toBe(false);
    expect(m.waistCm).toBeNull();
    expect(m.neckCm).toBeNull();
    expect(m.hipCm).toBeNull();
    expect(m.levels).toBeNull();
  });

  it('empty mask -> no_person', () => {
    const p = photo();
    p.mask = { ...p.mask, data: new Uint8Array(p.mask.data.length) };
    const m = measurePhoto(p, ctx());
    expect(m.flags).toContain('no_person');
    expect(m.valid).toBe(false);
    expect(m.waistCm).toBeNull();
  });

  it('level search failing (no person in a band) -> no_person', () => {
    const p = photo();
    // Wipe the neck/shoulder region so the neck search finds no run.
    for (let y = 80; y < 120; y++) p.mask.data.fill(0, y * p.mask.width, (y + 1) * p.mask.width);
    const m = measurePhoto(p, ctx({}));
    expect(m.flags).toContain('no_person');
    expect(m.valid).toBe(false);
    expect(m.neckCm).toBeNull();
  });

  it('wrist inside the torso -> arms_touching, invalid', () => {
    const p = photo();
    p.landmarks[LM.wristL] = { x: 200 - 20, y: 230, visibility: 1 };
    const m = measurePhoto(p, ctx());
    expect(m.flags).toContain('arms_touching');
    expect(m.valid).toBe(false);
    expect(m.waistCm).not.toBeNull();
  });

  it('a4 = null -> a4_missing, still valid, scale from height', () => {
    const m = measurePhoto(photo({}, { a4: null }), ctx({ heightCm: 180 }));
    expect(m.flags).toEqual(['a4_missing']);
    expect(m.valid).toBe(true);
    expect(m.cmPerPx).toBeCloseTo(180 / FIGURE_HEIGHT_PX, 9);
    expect(m.scaleSource).toBe('height');
    expect(m.a4LongPx).toBeNull();
    expect(m.a4ShortPx).toBeNull();
    expect(m.estimatedHeightCm).toBeNull(); // tautological with a height-based scale
  });

  it('with A4 records the scale source, the A4 sides in px and the estimated height', () => {
    const m = measurePhoto(photo(), ctx({ heightCm: HEIGHT_CM * 1.03 }));
    expect(m.scaleSource).toBe('a4');
    expect(m.a4LongPx).toBeCloseTo(99, 9);
    expect(m.a4ShortPx).toBeCloseTo(70, 9);
    expect(m.estimatedHeightCm).toBeCloseTo(HEIGHT_CM, 9);
  });

  it('a front photo with one shoulder hidden -> no_person', () => {
    const p = photo();
    p.landmarks[LM.shoulderR] = { ...p.landmarks[LM.shoulderR], visibility: 0.2 };
    expect(measurePhoto(p, ctx()).flags).toContain('no_person');
  });

  it('A4 5% smaller than the reference -> a4_size invalid; with travel -> valid', () => {
    const ref = 70 * 1.05; // reference = horizontal side of the sheet (70 px here)
    const normal = measurePhoto(photo(), ctx({ referenceA4LongPx: ref }));
    expect(normal.flags).toContain('a4_size');
    expect(normal.valid).toBe(false);
    const travel = measurePhoto(photo(), ctx({ referenceA4LongPx: ref, travel: true }));
    expect(travel.flags).not.toContain('a4_size');
    expect(travel.valid).toBe(true);
  });

  it('A4 within 3% of the reference -> no a4_size', () => {
    const m = measurePhoto(photo(), ctx({ referenceA4LongPx: 70 * 1.02 }));
    expect(m.flags).toEqual([]);
  });

  it('estimated height off by > 2% -> height warning, photo stays valid', () => {
    const m = measurePhoto(photo(), ctx({ heightCm: HEIGHT_CM * 1.03 }));
    expect(m.flags).toEqual(['height']);
    expect(m.valid).toBe(true);
    const ok = measurePhoto(photo(), ctx({ heightCm: HEIGHT_CM * 1.015 }));
    expect(ok.flags).not.toContain('height');
  });

  it('phoneTiltDeg 3 -> phone_tilt invalid; 2 is fine', () => {
    const m = measurePhoto(photo({}, { phoneTiltDeg: 3 }), ctx());
    expect(m.flags).toContain('phone_tilt');
    expect(m.valid).toBe(false);
    expect(measurePhoto(photo({}, { phoneTiltDeg: 2 }), ctx()).flags).toEqual([]);
    expect(measurePhoto(photo({}, { phoneTiltDeg: null }), ctx()).flags).toEqual([]);
  });

  it('shoulder line tilted 4 degrees -> tilt_pose invalid', () => {
    const p = photo();
    const l = p.landmarks[LM.shoulderL];
    const r = p.landmarks[LM.shoulderR];
    p.landmarks[LM.shoulderR] = { ...r, y: l.y + (r.x - l.x) * Math.tan((4 * Math.PI) / 180) };
    const m = measurePhoto(p, ctx());
    expect(m.flags).toContain('tilt_pose');
    expect(m.valid).toBe(false);
  });

  it('hip line tilted 4 degrees -> tilt_pose; 2 degrees is fine', () => {
    const tilt = (deg: number) => {
      const p = photo();
      const l = p.landmarks[LM.hipL];
      const r = p.landmarks[LM.hipR];
      p.landmarks[LM.hipR] = { ...r, y: l.y - (r.x - l.x) * Math.tan((deg * Math.PI) / 180) };
      return measurePhoto(p, ctx()).flags;
    };
    expect(tilt(4)).toContain('tilt_pose');
    expect(tilt(2)).not.toContain('tilt_pose');
  });

  it('valid front photo at a realistic scale (~0.1 cm/px at the body)', () => {
    const m = measurePhoto(photo({}, { a4: REALISTIC_A4 }), ctx({ heightCm: REALISTIC_HEIGHT_CM }));
    expect(m.flags).toEqual([]);
    expect(m.valid).toBe(true);
    expect(m.cmPerPx).toBeCloseTo(0.1, 9);
    expect(m.neckCm).toBeCloseTo(20 * 0.1, 6);
    expect(m.waistCm).toBeCloseTo(90 * 0.1, 6);
    expect(m.hipCm).toBeCloseTo(120 * 0.1, 6);
  });

  it('jagged mask inside a level band -> mask_irregular, still valid', () => {
    const p = photo({}, { a4: REALISTIC_A4 });
    // Trim 10 px off both sides of one row just below the male waist level (221.4).
    const y = 223;
    for (let x = 155; x < 165; x++) p.mask.data[y * p.mask.width + x] = 0;
    for (let x = 235; x < 245; x++) p.mask.data[y * p.mask.width + x] = 0;
    const m = measurePhoto(p, ctx({ heightCm: REALISTIC_HEIGHT_CM }));
    expect(m.flags).toEqual(['mask_irregular']);
    expect(m.valid).toBe(true);
    expect(m.waistCm).toBeCloseTo(90 * 0.1, 6); // median ignores the jagged row
  });
});

describe('measurePhoto — side', () => {
  it('valid side photo measures depths; front-only checks do not apply', () => {
    const m = measurePhoto(photo({ view: 'side' }), ctx());
    expect(m.flags).toEqual([]); // wrists overlap the torso in profile: no arms_touching
    expect(m.valid).toBe(true);
    expect(m.view).toBe('side');
    expect(m.neckCm).toBeCloseTo(18 * BODY_CM_PER_PX, 6);
    expect(m.waistCm).toBeCloseTo(60 * BODY_CM_PER_PX, 6);
    expect(m.hipCm).toBeCloseTo(76 * BODY_CM_PER_PX, 6);
  });

  it('shoulders far apart in profile -> side_rotated invalid', () => {
    const p = photo({ view: 'side' });
    p.landmarks[LM.shoulderL] = { ...p.landmarks[LM.shoulderL], x: 200 - 20 };
    p.landmarks[LM.shoulderR] = { ...p.landmarks[LM.shoulderR], x: 200 + 20 };
    const m = measurePhoto(p, ctx()); // 40 / (120 - 70) = 0.8 > 0.6
    expect(m.flags).toContain('side_rotated');
    expect(m.valid).toBe(false);
  });

  it('far-side shoulder/hip/ankle hidden -> still valid (only the more visible of each pair is required)', () => {
    const p = photo({ view: 'side' });
    for (const i of [LM.shoulderL, LM.hipL, LM.ankleL]) p.landmarks[i] = { ...p.landmarks[i], visibility: 0.1 };
    const m = measurePhoto(p, ctx());
    expect(m.flags).toEqual([]);
    expect(m.valid).toBe(true);
    expect(m.waistCm).toBeCloseTo(60 * BODY_CM_PER_PX, 6);
  });

  it('both ankles hidden in profile -> no_person', () => {
    const p = photo({ view: 'side' });
    for (const i of [LM.ankleL, LM.ankleR]) p.landmarks[i] = { ...p.landmarks[i], visibility: 0.3 };
    expect(measurePhoto(p, ctx()).flags).toContain('no_person');
  });

  it('side_rotated is not checked on front photos', () => {
    expect(measurePhoto(photo(), ctx()).flags).not.toContain('side_rotated');
  });
});
