import { describe, it, expect } from 'vitest';
import { detectA4, type RGBAImage } from '../../src/measure/a4';
import { quadSidesPx } from '../../src/measure/scale';
import { makeMask } from '../helpers/masks';

const BG = 120;
const SHEET = 250;

/**
 * Grey image with an anti-aliased white sheet (short × long px, portrait) centred at (cx, cy)
 * and rotated by `deg`. Pixel (x, y) covers [x, x+1) × [y, y+1); coverage by 8×8 supersampling.
 */
function makeSheetImage(
  w: number, h: number, sheet: { cx: number; cy: number; short: number; long: number; deg: number },
): RGBAImage {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    data[i * 4] = BG; data[i * 4 + 1] = BG; data[i * 4 + 2] = BG; data[i * 4 + 3] = 255;
  }
  const t = (sheet.deg * Math.PI) / 180;
  const cos = Math.cos(t), sin = Math.sin(t);
  const reach = Math.hypot(sheet.short, sheet.long) / 2 + 2;
  const N = 8;
  for (let y = Math.floor(sheet.cy - reach); y <= Math.ceil(sheet.cy + reach); y++) {
    for (let x = Math.floor(sheet.cx - reach); x <= Math.ceil(sheet.cx + reach); x++) {
      let inside = 0;
      for (let j = 0; j < N; j++) {
        for (let i = 0; i < N; i++) {
          const dx = x + (i + 0.5) / N - sheet.cx;
          const dy = y + (j + 0.5) / N - sheet.cy;
          const u = dx * cos + dy * sin;
          const v = -dx * sin + dy * cos;
          if (Math.abs(u) <= sheet.short / 2 && Math.abs(v) <= sheet.long / 2) inside++;
        }
      }
      const c = inside / (N * N);
      const val = Math.round(BG + (SHEET - BG) * c);
      const p = (y * w + x) * 4;
      data[p] = val; data[p + 1] = val; data[p + 2] = val;
    }
  }
  return { width: w, height: h, data };
}

/** Axis-aligned sheet with exact fractional edges [x0, x1) × [y0, y1) (area coverage). */
function makeShiftedSheet(w: number, h: number, x0: number, y0: number, x1: number, y1: number): RGBAImage {
  const data = new Uint8ClampedArray(w * h * 4);
  const overlap = (a0: number, a1: number, p: number) => Math.max(0, Math.min(a1, p + 1) - Math.max(a0, p));
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const c = overlap(x0, x1, x) * overlap(y0, y1, y);
      const val = Math.round(BG + (SHEET - BG) * c);
      const p = (y * w + x) * 4;
      data[p] = val; data[p + 1] = val; data[p + 2] = val; data[p + 3] = 255;
    }
  }
  return { width: w, height: h, data };
}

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

  describe('sub-pixel refinement on the full-resolution image', () => {
    // ~9 px/cm: 29.7 cm -> 267.3 px, 21.0 cm -> 189 px.
    const LONG = 267.3;
    const SHORT = 189;

    it('A4 rotated by 1.5° on 1500×2000: long within 0.3%, short within 0.5%', () => {
      const img = makeSheetImage(1500, 2000, { cx: 1150.4, cy: 1020.7, short: SHORT, long: LONG, deg: 1.5 });
      const q = detectA4(img);
      expect(q).not.toBeNull();
      const { longPx, shortPx } = quadSidesPx(q!);
      expect(Math.abs(longPx / LONG - 1)).toBeLessThanOrEqual(0.003);
      expect(Math.abs(shortPx / SHORT - 1)).toBeLessThanOrEqual(0.005);
      // Corners follow the rotation (TL is higher than TR for a clockwise turn in screen coords).
      const [tl, tr] = q!;
      expect(tr.y - tl.y).toBeCloseTo(SHORT * Math.sin((1.5 * Math.PI) / 180), 0);
    });

    it('sub-pixel-shifted sheet with anti-aliased edges: both sides within 0.3%', () => {
      const x0 = 1000.3, y0 = 700.6;
      const img = makeShiftedSheet(1500, 2000, x0, y0, x0 + SHORT, y0 + LONG);
      const q = detectA4(img);
      expect(q).not.toBeNull();
      const { longPx, shortPx } = quadSidesPx(q!);
      expect(Math.abs(longPx / LONG - 1)).toBeLessThanOrEqual(0.003);
      expect(Math.abs(shortPx / SHORT - 1)).toBeLessThanOrEqual(0.003);
      expect(q![0].x).toBeCloseTo(x0, 0);
      expect(q![0].y).toBeCloseTo(y0, 0);
    });

    it('stays fast on 1500×2000 (< 150 ms)', () => {
      const img = makeSheetImage(1500, 2000, { cx: 1150, cy: 1000, short: SHORT, long: LONG, deg: 1.5 });
      detectA4(img); // warm-up (JIT)
      const t0 = performance.now();
      detectA4(img);
      expect(performance.now() - t0).toBeLessThan(150);
    });
  });
});

describe('boxToQuad (fallback grosso)', () => {
  it('usa coordenadas contínuas: lados iguais às larguras da caixa', async () => {
    const { boxToQuad } = await import('../../src/measure/a4');
    const q = boxToQuad({ left: 400, right: 484, top: 300, bottom: 419 });
    const { longPx, shortPx } = quadSidesPx(q);
    expect(longPx).toBeCloseTo(119, 6);
    expect(shortPx).toBeCloseTo(84, 6);
  });

  it('concorda com o refinado numa folha alinhada (diferença < 0,5 px)', async () => {
    const { boxToQuad } = await import('../../src/measure/a4');
    const img = makeSheetImage(600, 800, { cx: 442, cy: 359.5, short: 84, long: 119, deg: 0 });
    const refined = detectA4(img)!;
    const r = quadSidesPx(refined);
    const c = quadSidesPx(boxToQuad({ left: 400, right: 484, top: 300, bottom: 419 }));
    expect(Math.abs(r.longPx - c.longPx)).toBeLessThan(0.5);
    expect(Math.abs(r.shortPx - c.shortPx)).toBeLessThan(0.5);
  });
});

/** Wall with a soft horizontal shading and a coloured sheet (axis-aligned or rotated), anti-aliased. */
function makeColourScene(
  w: number, h: number,
  sheet: { cx: number; cy: number; short: number; long: number; deg: number; rgb: [number, number, number] },
  wall: [number, number, number],
  backing?: { short: number; long: number; rgb: [number, number, number] },
): RGBAImage {
  const data = new Uint8ClampedArray(w * h * 4);
  const t = (sheet.deg * Math.PI) / 180;
  const cos = Math.cos(t), sin = Math.sin(t);
  const inside = (x: number, y: number, hw: number, hh: number) => {
    const dx = x - sheet.cx, dy = y - sheet.cy;
    const u = dx * cos + dy * sin, v = -dx * sin + dy * cos;
    return Math.abs(u) <= hw && Math.abs(v) <= hh;
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const shade = 1 - 0.15 * (x / w); // gentle shading across the wall
      let acc = [0, 0, 0];
      for (let sy = 0; sy < 2; sy++) for (let sx = 0; sx < 2; sx++) {
        const px = x + (sx + 0.5) / 2, py = y + (sy + 0.5) / 2;
        let c = wall.map((v) => v * shade);
        if (backing && inside(px, py, backing.short / 2, backing.long / 2)) c = backing.rgb;
        if (inside(px, py, sheet.short / 2, sheet.long / 2)) c = sheet.rgb;
        acc = acc.map((a, i) => a + c[i]);
      }
      const p = (y * w + x) * 4;
      data[p] = acc[0] / 4; data[p + 1] = acc[1] / 4; data[p + 2] = acc[2] / 4; data[p + 3] = 255;
    }
  }
  return { width: w, height: h, data };
}

describe('detectA4 com folha colorida de mesmo brilho da parede', () => {
  const CREAM: [number, number, number] = [211, 201, 166];
  const WALL: [number, number, number] = [195, 200, 206];

  it('encontra a folha creme na parede branca e mede os lados com precisão', () => {
    const img = makeColourScene(924, 2000, { cx: 600, cy: 1010, short: 84, long: 118.8, deg: 0, rgb: CREAM }, WALL);
    const q = detectA4(img);
    expect(q).not.toBeNull();
    const s = quadSidesPx(q!);
    expect(Math.abs(s.longPx / 118.8 - 1)).toBeLessThan(0.005);
    expect(Math.abs(s.shortPx / 84 - 1)).toBeLessThan(0.008);
  });

  it('também com a folha girada 1,5°', () => {
    const img = makeColourScene(924, 2000, { cx: 600, cy: 1010, short: 84, long: 118.8, deg: 1.5, rgb: CREAM }, WALL);
    const q = detectA4(img);
    expect(q).not.toBeNull();
    const s = quadSidesPx(q!);
    expect(Math.abs(s.longPx / 118.8 - 1)).toBeLessThan(0.005);
    expect(Math.abs(s.shortPx / 84 - 1)).toBeLessThan(0.008);
  });

  it('folha branca sobre papelão escuro maior: devolve a folha, não o papelão', () => {
    const img = makeColourScene(924, 2000, { cx: 600, cy: 1010, short: 84, long: 118.8, deg: 0, rgb: [245, 245, 245] },
      [150, 150, 150], { short: 130, long: 170, rgb: [40, 35, 30] });
    const q = detectA4(img);
    expect(q).not.toBeNull();
    const s = quadSidesPx(q!);
    expect(Math.abs(s.longPx / 118.8 - 1)).toBeLessThan(0.005);
  });

  it('busca por cor não aceita um retângulo 4:3 (quadro, TV) como A4', () => {
    const img = makeColourScene(924, 2000, { cx: 600, cy: 1010, short: 90, long: 120, deg: 0, rgb: [120, 110, 100] }, WALL);
    expect(detectA4(img)).toBeNull();
  });

  it('busca por cor ignora regiões que tocam a borda da imagem', () => {
    const img = makeColourScene(924, 2000, { cx: 42, cy: 1010, short: 84, long: 118.8, deg: 0, rgb: CREAM }, WALL);
    expect(detectA4(img)).toBeNull();
  });

  it('parede lisa sem folha: null', () => {
    const img = makeColourScene(924, 2000, { cx: -500, cy: -500, short: 1, long: 1, deg: 0, rgb: CREAM }, WALL);
    expect(detectA4(img)).toBeNull();
  });
});
