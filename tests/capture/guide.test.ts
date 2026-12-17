import { describe, expect, it } from 'vitest';
import { evaluateFrame, ISSUE_TEXT, ReadyTimer, type FrameState } from '../../src/capture/guide';
import { makeFigure } from '../helpers/figure';
import type { Landmarks, Quad, View } from '../../src/measure/types';

/** Folha em pé com `horizontal` px de largura (o tamanho comparado com a referência). */
const quad = (horizontal: number): Quad => {
  const vertical = horizontal / 0.707;
  return [{ x: 0, y: 0 }, { x: horizontal, y: 0 }, { x: horizontal, y: vertical }, { x: 0, y: vertical }];
};

function base(view: View = 'front'): FrameState {
  const lm = makeFigure({ view: view === 'side' ? 'side' : 'front' }).landmarks;
  if (view !== 'side') { // arms away from the body
    lm[15] = { ...lm[15], x: lm[15].x - 40 };
    lm[16] = { ...lm[16], x: lm[16].x + 40 };
  }
  return { view, landmarks: lm, a4: quad(100), frameW: 400, frameH: 400, tiltDeg: 0, referenceA4LongPx: 500, travel: false };
}
const withLm = (s: FrameState, fn: (lm: Landmarks) => void): FrameState => {
  const lm = s.landmarks!.map((l) => ({ ...l }));
  fn(lm);
  return { ...s, landmarks: lm };
};

describe('evaluateFrame', () => {
  it('returns [] when everything is ok (front, side, back)', () => {
    expect(evaluateFrame(base('front'))).toEqual([]);
    expect(evaluateFrame(base('back'))).toEqual([]);
    expect(evaluateFrame(base('side'))).toEqual([]);
  });
  it('no_person returns only that', () => {
    expect(evaluateFrame({ ...base(), landmarks: null, a4: null })).toEqual(['no_person']);
  });
  it('not_full_body: low visibility or outside frame', () => {
    expect(evaluateFrame(withLm(base(), (l) => { l[27].visibility = 0.3; }))).toEqual(['not_full_body']);
    expect(evaluateFrame(withLm(base(), (l) => { l[0].visibility = 0.3; }))).toEqual(['not_full_body']);
    expect(evaluateFrame(withLm(base(), (l) => { l[28].y = 420; }))).toEqual(['not_full_body']);
    expect(evaluateFrame(withLm(base(), (l) => { l[0].y = -1; }))).toEqual(['not_full_body']);
  });
  it('phone_tilted', () => {
    expect(evaluateFrame({ ...base(), tiltDeg: 2.5 })).toEqual(['phone_tilted']);
    expect(evaluateFrame({ ...base(), tiltDeg: null })).toEqual([]);
  });
  it('a4_missing', () => {
    expect(evaluateFrame({ ...base(), a4: null })).toEqual(['a4_missing']);
  });
  it('too_close / too_far with tolerance and travel mode', () => {
    expect(evaluateFrame({ ...base(), a4: quad(104) })).toEqual(['too_close']);
    expect(evaluateFrame({ ...base(), a4: quad(96) })).toEqual(['too_far']);
    expect(evaluateFrame({ ...base(), a4: quad(102) })).toEqual([]);
    expect(evaluateFrame({ ...base(), a4: quad(110), travel: true })).toEqual([]);
    expect(evaluateFrame({ ...base(), a4: quad(120), travel: true })).toEqual(['too_close']);
    expect(evaluateFrame({ ...base(), a4: quad(80), travel: true })).toEqual(['too_far']);
    expect(evaluateFrame({ ...base(), a4: quad(150), referenceA4LongPx: null })).toEqual([]);
  });
  it('converts live A4 size to normalized pixels using frameH', () => {
    const s = { ...base(), frameH: 3840, frameW: 2160, referenceA4LongPx: 100 };
    const lm = s.landmarks!.map((l) => ({ ...l, x: l.x * 5, y: l.y * 9.6 }));
    const f = { ...s, landmarks: lm };
    expect(evaluateFrame({ ...f, a4: quad(192) })).toEqual([]);
    expect(evaluateFrame({ ...f, a4: quad(200) })).toEqual(['too_close']);
    expect(evaluateFrame({ ...f, a4: quad(185) })).toEqual(['too_far']);
  });
  it('side: only the more visible of each pair (shoulders, hips, ankles) must be visible', () => {
    const hiddenFar = withLm(base('side'), (l) => { for (const i of [11, 23, 27]) l[i].visibility = 0.1; });
    expect(evaluateFrame(hiddenFar)).toEqual([]);
    expect(evaluateFrame(withLm(base('side'), (l) => { l[27].visibility = 0.2; l[28].visibility = 0.3; })))
      .toEqual(['not_full_body']);
    expect(evaluateFrame(withLm(base('side'), (l) => { l[23].visibility = 0.2; l[24].visibility = 0.3; })))
      .toEqual(['not_full_body']);
    // Front still needs both ankles.
    expect(evaluateFrame(withLm(base(), (l) => { l[27].visibility = 0.1; }))).toEqual(['not_full_body']);
  });
  it('side: the hidden far shoulder does not move the body axis', () => {
    // Far shoulder estimated far above: with averaging, the neck span would collapse.
    const s = withLm(base('side'), (l) => { l[11] = { x: l[11].x, y: 40, visibility: 0.1 }; });
    expect(evaluateFrame(s)).toEqual([]);
  });
  it('degenerate torso (mouth not above shoulders) -> not_full_body', () => {
    const s = withLm(base(), (l) => { l[9].y = 130; l[10].y = 130; });
    expect(evaluateFrame(s)).toEqual(['not_full_body']);
  });
  it('shoulders_tilted (front)', () => {
    expect(evaluateFrame(withLm(base(), (l) => { l[11].y -= 6; l[12].y += 6; }))).toEqual(['shoulders_tilted']);
  });
  it('arms_down (front only)', () => {
    const s = withLm(base(), (l) => { l[15].x = l[11].x - 5; });
    expect(evaluateFrame(s)).toEqual(['arms_down']);
    expect(evaluateFrame({ ...s, view: 'back' })).toEqual([]);
  });
  it('not_facing (front/back)', () => {
    const s = withLm(base(), (l) => { l[11].x = 195; l[12].x = 205; l[15].x = 100; l[16].x = 300; });
    expect(evaluateFrame(s)).toEqual(['not_facing']);
  });
  it('not_profile (side)', () => {
    const s = withLm(base('side'), (l) => { l[11].x = 160; l[12].x = 240; });
    expect(evaluateFrame(s)).toEqual(['not_profile']);
  });
  it('orders issues by priority', () => {
    expect(evaluateFrame({ ...base(), tiltDeg: 5, a4: null })).toEqual(['phone_tilted', 'a4_missing']);
  });
  it('has pt-BR text for every issue', () => {
    expect(Object.keys(ISSUE_TEXT)).toHaveLength(10);
  });
});

describe('ReadyTimer', () => {
  it('fires after holdMs of continuous readiness', () => {
    const t = new ReadyTimer(1500);
    expect(t.update(true, 0)).toBe(false);
    expect(t.update(true, 1000)).toBe(false);
    expect(t.update(true, 1600)).toBe(true);
  });
  it('resets on interruption', () => {
    const t = new ReadyTimer(1500);
    t.update(true, 0);
    t.update(false, 1000);
    expect(t.update(true, 1600)).toBe(false);
    expect(t.update(true, 3200)).toBe(true);
  });
});
