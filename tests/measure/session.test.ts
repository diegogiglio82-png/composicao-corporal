import { describe, expect, it } from 'vitest';
import { measureSession, type SessionResult } from '../../src/measure/session';
import { measurePhoto, type PhotoContext, type PhotoMeasure } from '../../src/measure/photo';
import { ellipseCircumference } from '../../src/measure/ellipse';
import { navyBodyFat } from '../../src/measure/navy';
import { DEFAULT_SETUP, type Quad } from '../../src/measure/types';
import { makeFigure } from '../helpers/figure';

const ctx = (over: Partial<PhotoContext> = {}): PhotoContext => ({
  sex: 'M', heightCm: 178, setup: DEFAULT_SETUP, waistRatio: 0.78,
  referenceA4LongPx: null, travel: false, ...over,
});

let seq = 0;
const pm = (
  view: 'front' | 'side',
  cm: { neck: number; waist: number; hip: number },
  valid = true,
  scaleSource: 'a4' | 'height' = 'a4',
): PhotoMeasure => ({
  photoId: `${view}-${++seq}`, view, levels: { neckY: 100, waistY: 200, hipY: 270 }, cmPerPx: 0.1,
  neckCm: cm.neck, waistCm: cm.waist, hipCm: cm.hip,
  flags: [...(valid ? [] : ['phone_tilt' as const]), ...(scaleSource === 'height' ? ['a4_missing' as const] : [])],
  valid, scaleSource,
  a4LongPx: scaleSource === 'a4' ? 300 : null, a4ShortPx: scaleSource === 'a4' ? 212 : null,
  estimatedHeightCm: scaleSource === 'a4' ? 178 : null,
});

const prev = (circ: { neck: number; waist: number; hip: number }): SessionResult => ({
  widths: { neck: 0, waist: 0, hip: 0 }, depths: { neck: 0, waist: 0, hip: 0 },
  circumferences: circ, bodyFatRaw: 0, usedPhotoIds: [], discardedPhotoIds: [], sessionFlags: [],
  scaleSource: { front: 'a4', side: 'a4' },
});

describe('measureSession', () => {
  it('per-level median of valid photos; circumferences by ellipse; Navy body fat', () => {
    const f1 = pm('front', { neck: 12, waist: 30, hip: 34 });
    const f2 = pm('front', { neck: 13, waist: 31, hip: 35 });
    const f3 = pm('front', { neck: 11, waist: 40, hip: 33 });
    const s1 = pm('side', { neck: 11, waist: 24, hip: 26 });
    const out = measureSession([f1, f2, f3, s1], ctx(), []);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    const r = out.result;
    expect(r.widths.waist).toBe(31);
    expect(r.widths).toEqual({ neck: 12, waist: 31, hip: 34 });
    expect(r.depths).toEqual({ neck: 11, waist: 24, hip: 26 });
    expect(r.circumferences.neck).toBeCloseTo(ellipseCircumference(12, 11), 9);
    expect(r.circumferences.waist).toBeCloseTo(ellipseCircumference(31, 24), 9);
    expect(r.circumferences.hip).toBeCloseTo(ellipseCircumference(34, 26), 9);
    expect(r.bodyFatRaw).toBeCloseTo(
      navyBodyFat('M', 178, r.circumferences.neck, r.circumferences.waist), 9);
    expect(r.usedPhotoIds).toEqual([f1.photoId, f2.photoId, f3.photoId, s1.photoId]);
    expect(r.discardedPhotoIds).toEqual([]);
    expect(r.sessionFlags).toEqual([]);
  });

  it('per view: when any valid photo has an A4 scale, height-scaled photos are left out', () => {
    const f1 = pm('front', { neck: 12, waist: 30, hip: 34 });
    const f2 = pm('front', { neck: 13, waist: 32, hip: 36 });
    const fh = pm('front', { neck: 20, waist: 50, hip: 50 }, true, 'height');
    const sh1 = pm('side', { neck: 11, waist: 24, hip: 26 }, true, 'height');
    const sh2 = pm('side', { neck: 11, waist: 26, hip: 28 }, true, 'height');
    const out = measureSession([f1, fh, f2, sh1, sh2], ctx(), []);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.result.widths).toEqual({ neck: 12.5, waist: 31, hip: 35 }); // fh ignored
    expect(out.result.depths).toEqual({ neck: 11, waist: 25, hip: 27 }); // no A4 in profile: height scale used
    expect(out.result.scaleSource).toEqual({ front: 'a4', side: 'height' });
    expect(out.result.usedPhotoIds).toEqual([f1.photoId, f2.photoId, sh1.photoId, sh2.photoId]);
    expect(out.result.discardedPhotoIds).toEqual([fh.photoId]);
  });

  it('measures stored before scaleSource existed: inferred from the a4_missing flag', () => {
    const old = (p: PhotoMeasure): PhotoMeasure => {
      const { scaleSource: _s, ...rest } = p;
      return rest as PhotoMeasure;
    };
    const f1 = old(pm('front', { neck: 12, waist: 30, hip: 34 }));
    const fh = old(pm('front', { neck: 20, waist: 50, hip: 50 }, true, 'height'));
    const s1 = old(pm('side', { neck: 11, waist: 24, hip: 26 }));
    const out = measureSession([f1, fh, s1], ctx(), []);
    expect(out.ok && out.result.widths).toEqual({ neck: 12, waist: 30, hip: 34 });
    expect(out.ok && out.result.scaleSource).toEqual({ front: 'a4', side: 'a4' });
  });

  it('ignores invalid photos and lists them as discarded', () => {
    const f1 = pm('front', { neck: 12, waist: 30, hip: 34 });
    const bad = pm('front', { neck: 50, waist: 90, hip: 90 }, false);
    const s1 = pm('side', { neck: 11, waist: 24, hip: 26 });
    const out = measureSession([f1, bad, s1], ctx(), []);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.result.widths).toEqual({ neck: 12, waist: 30, hip: 34 });
    expect(out.result.usedPhotoIds).toEqual([f1.photoId, s1.photoId]);
    expect(out.result.discardedPhotoIds).toEqual([bad.photoId]);
  });

  it('female: hip enters the Navy formula', () => {
    const f = pm('front', { neck: 11, waist: 28, hip: 36 });
    const s = pm('side', { neck: 10, waist: 20, hip: 26 });
    const out = measureSession([f, s], ctx({ sex: 'F', heightCm: 165 }), []);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    const c = out.result.circumferences;
    expect(out.result.bodyFatRaw).toBeCloseTo(navyBodyFat('F', 165, c.neck, c.waist, c.hip), 9);
  });

  it('only invalid fronts -> no_valid_front', () => {
    const out = measureSession(
      [pm('front', { neck: 12, waist: 30, hip: 34 }, false), pm('side', { neck: 11, waist: 24, hip: 26 })],
      ctx(), []);
    expect(out).toEqual({ ok: false, reason: 'no_valid_front' });
  });

  it('no valid side -> no_valid_side', () => {
    const out = measureSession(
      [pm('front', { neck: 12, waist: 30, hip: 34 }), pm('side', { neck: 11, waist: 24, hip: 26 }, false)],
      ctx(), []);
    expect(out).toEqual({ ok: false, reason: 'no_valid_side' });
  });

  it('waist circumference 5% above the mean of the last 3 sessions -> drift', () => {
    const photos = [pm('front', { neck: 12, waist: 30, hip: 34 }), pm('side', { neck: 11, waist: 24, hip: 26 })];
    const neck = ellipseCircumference(12, 11);
    const waist = ellipseCircumference(30, 24);
    const hip = ellipseCircumference(34, 26);
    const base = waist / 1.05;
    const previous = [
      prev({ neck, waist: base - 0.5, hip }),
      prev({ neck, waist: base, hip }),
      prev({ neck, waist: base + 0.5, hip }),
      // 4th most recent: outside the window. Including it would pull the mean
      // to ~0.99 x waist (no drift), so this distinguishes 3 entries from 4.
      prev({ neck, waist: waist * 1.1, hip }),
    ];
    const out = measureSession(photos, ctx(), previous);
    expect(out.ok && out.result.sessionFlags).toEqual(['drift']);
  });

  it('within 4% of the recent mean -> no drift; no history -> no drift', () => {
    const photos = [pm('front', { neck: 12, waist: 30, hip: 34 }), pm('side', { neck: 11, waist: 24, hip: 26 })];
    const neck = ellipseCircumference(12, 11);
    const waist = ellipseCircumference(30, 24);
    const hip = ellipseCircumference(34, 26);
    const out = measureSession(photos, ctx(), [prev({ neck, waist: waist / 1.03, hip })]);
    expect(out.ok && out.result.sessionFlags).toEqual([]);
    const none = measureSession(photos, ctx(), []);
    expect(none.ok && none.result.sessionFlags).toEqual([]);
  });

  it('throws a descriptive error when the Navy formula cannot be computed (waist <= neck)', () => {
    const photos = [pm('front', { neck: 30, waist: 20, hip: 34 }), pm('side', { neck: 25, waist: 18, hip: 26 })];
    expect(() => measureSession(photos, ctx(), [])).toThrow(/gordura/);
  });

  it('end to end: synthetic front + side photos with A4 scale', () => {
    const a4: Quad = [{ x: 300, y: 20 }, { x: 370, y: 20 }, { x: 370, y: 119 }, { x: 300, y: 119 }];
    const s = (0.3 * (267.3 - 29.7 - 10)) / 267.3;
    const c = ctx({ heightCm: 360 * s });
    const front = makeFigure();
    const side = makeFigure({ view: 'side' });
    const photos = [
      measurePhoto({ photoId: 'f', view: 'front', ...front, a4, phoneTiltDeg: 0 }, c),
      measurePhoto({ photoId: 's', view: 'side', ...side, a4, phoneTiltDeg: 0 }, c),
    ];
    const out = measureSession(photos, c, []);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.result.widths.waist).toBeCloseTo(90 * s, 6);
    expect(out.result.depths.waist).toBeCloseTo(60 * s, 6);
    expect(out.result.circumferences.waist).toBeCloseTo(ellipseCircumference(90 * s, 60 * s), 6);
    expect(out.result.usedPhotoIds).toEqual(['f', 's']);
  });
});
