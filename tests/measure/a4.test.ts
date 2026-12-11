import { describe, it, expect } from 'vitest';
import { detectA4, type RGBAImage } from '../../src/measure/a4';
import { makeMask } from '../helpers/masks';

function makeImage(w: number, h: number, rect?: { x: number; y: number; w: number; h: number }): RGBAImage {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const inRect = rect && x >= rect.x && x < rect.x + rect.w && y >= rect.y && y < rect.y + rect.h;
      const v = inRect ? 255 : 120;
      const i = (y * w + x) * 4;
      data[i] = v; data[i + 1] = v; data[i + 2] = v; data[i + 3] = 255;
    }
  }
  return { width: w, height: h, data };
}

describe('detectA4', () => {
  it('finds a white A4-proportioned rectangle', () => {
    const q = detectA4(makeImage(600, 800, { x: 400, y: 300, w: 84, h: 119 }));
    expect(q).not.toBeNull();
    const [tl, tr, br, bl] = q!;
    const near = (p: { x: number; y: number }, x: number, y: number) => {
      expect(Math.abs(p.x - x)).toBeLessThanOrEqual(3);
      expect(Math.abs(p.y - y)).toBeLessThanOrEqual(3);
    };
    near(tl, 400, 300); near(tr, 483, 300); near(br, 483, 418); near(bl, 400, 418);
  });

  it('finds an A4 in landscape orientation', () => {
    const q = detectA4(makeImage(600, 800, { x: 100, y: 500, w: 119, h: 84 }));
    expect(q).not.toBeNull();
  });

  it('returns null when the rectangle is covered by the person mask', () => {
    const img = makeImage(600, 800, { x: 400, y: 300, w: 84, h: 119 });
    const mask = makeMask(600, 800, (x, y) => x >= 390 && x < 500 && y >= 290 && y < 430);
    expect(detectA4(img, mask)).toBeNull();
  });

  it('works when the mask has different dimensions than the image', () => {
    const img = makeImage(600, 800, { x: 400, y: 300, w: 84, h: 119 });
    const mask = makeMask(300, 400, (x, y) => x >= 195 && x < 250 && y >= 145 && y < 215);
    expect(detectA4(img, mask)).toBeNull();
  });

  it('returns null for a square (wrong aspect ratio)', () => {
    expect(detectA4(makeImage(600, 800, { x: 300, y: 300, w: 100, h: 100 }))).toBeNull();
  });

  it('returns null when there is nothing white', () => {
    expect(detectA4(makeImage(600, 800))).toBeNull();
  });
});
