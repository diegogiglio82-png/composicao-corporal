import type { Mask } from '../../src/measure/types';

export function makeMask(w: number, h: number, fill: (x: number, y: number) => boolean): Mask {
  const data = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (fill(x, y)) data[y * w + x] = 1;
    }
  }
  return { width: w, height: h, data };
}
