import { describe, expect, it } from 'vitest';
import { bandWidths, extremeRow, median, runAt, silhouetteExtent } from '../../src/measure/mask';
import { makeMask } from '../helpers/masks';

describe('runAt', () => {
  const rect = makeMask(100, 100, (x) => x >= 40 && x <= 59);
  it('returns the run containing cx', () => {
    expect(runAt(rect, 50, 50)).toEqual({ left: 40, right: 59, width: 20 });
  });
  it('returns null when cx is not person', () => {
    expect(runAt(rect, 50, 10)).toBeNull();
  });
  it('ignores separate blocks (arm)', () => {
    const m = makeMask(100, 100, (x) => (x >= 40 && x <= 59) || (x >= 62 && x <= 66));
    expect(runAt(m, 50, 50)!.width).toBe(20);
  });
  it('rounds non-integer inputs and returns null out of range', () => {
    expect(runAt(rect, 50.4, 49.6)!.width).toBe(20);
    expect(runAt(rect, -1, 50)).toBeNull();
    expect(runAt(rect, 100, 50)).toBeNull();
    expect(runAt(rect, 50, 100)).toBeNull();
  });
});

describe('bandWidths', () => {
  it('collects widths, skips nulls, clamps to image', () => {
    const m = makeMask(100, 100, (x, y) => y >= 10 && x >= 40 && x <= 59);
    expect(bandWidths(m, 11, 3, 50)).toEqual([20, 20, 20, 20, 20]);
    expect(bandWidths(m, 99, 5, 50)).toHaveLength(6);
  });
});

describe('median', () => {
  it('computes median', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([1, 2, 3, 4])).toBe(2.5);
    expect(() => median([])).toThrow();
  });
});

describe('extremeRow', () => {
  const hourglass = makeMask(100, 100, (x, y) => Math.abs(x - 50) < (20 + Math.abs(y - 50)) / 2);
  it('finds min and max rows', () => {
    const min = extremeRow(hourglass, 20, 80, 50, 'min');
    expect(min).toBeGreaterThanOrEqual(49);
    expect(min).toBeLessThanOrEqual(51);
    const max = extremeRow(hourglass, 20, 50, 50, 'max');
    expect(max).toBeGreaterThanOrEqual(20);
    expect(max).toBeLessThanOrEqual(22);
  });
  it('throws when no row has a run', () => {
    expect(() => extremeRow(hourglass, 0, 5, 0, 'min')).toThrow();
  });
});

describe('silhouetteExtent', () => {
  it('null for empty mask', () => {
    expect(silhouetteExtent(makeMask(10, 10, () => false))).toBeNull();
  });
  it('top and bottom rows', () => {
    const m = makeMask(10, 10, (x, y) => y >= 2 && y <= 7 && x === 5);
    expect(silhouetteExtent(m)).toEqual({ top: 2, bottom: 7 });
  });
});
