import { describe, it, expect } from 'vitest';
import { readExif, exifChanged } from '../../src/importer/exif';
import type { ExifInfo } from '../../src/store/db';

const base: ExifInfo = { model: 'SM-S921B', focalLength: 6.3, width: 4000, height: 3000 };

describe('exifChanged', () => {
  it('mesmo EXIF -> false', () => {
    expect(exifChanged(base, { ...base })).toBe(false);
  });
  it('modelo diferente -> true', () => {
    expect(exifChanged(base, { ...base, model: 'iPhone 15' })).toBe(true);
  });
  it('focal 6.3 vs 2.2 -> true', () => {
    expect(exifChanged(base, { ...base, focalLength: 2.2 })).toBe(true);
  });
  it('focal dentro de 0,05 mm -> false', () => {
    expect(exifChanged(base, { ...base, focalLength: 6.33 })).toBe(false);
  });
  it('4000 vs 3000 px -> true', () => {
    expect(exifChanged(base, { ...base, width: 3000, height: 2250 })).toBe(true);
  });
  it('dimensão dentro de 2% -> false', () => {
    expect(exifChanged(base, { ...base, width: 4050, height: 3000 })).toBe(false);
  });
  it('campos null não contam como mudança', () => {
    expect(exifChanged(base, { model: null, focalLength: null, width: 0, height: 0 })).toBe(false);
    expect(exifChanged({ model: null, focalLength: null, width: 0, height: 0 }, base)).toBe(false);
  });
});

describe('readExif', () => {
  it('JPEG mínimo sem EXIF -> model null, sem lançar', async () => {
    const jpeg = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], { type: 'image/jpeg' });
    const info = await readExif(jpeg);
    expect(info.model).toBeNull();
    expect(info.focalLength).toBeNull();
    expect(info.width).toBe(0);
    expect(info.height).toBe(0);
  });
});
