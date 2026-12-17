import { describe, it, expect } from 'vitest';
import { quadSidesPx, cmPerPxWall, cmPerPxWallVertical, a4HorizontalPx, bodyScale, estimatedHeightCm } from '../../src/measure/scale';
import { DEFAULT_SETUP, type Quad } from '../../src/measure/types';
import { makeMask } from '../helpers/masks';

const quad = (w: number, h: number): Quad => [
  { x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h },
];

describe('scale', () => {
  it('quadSidesPx returns the longer pair as longPx regardless of orientation', () => {
    expect(quadSidesPx(quad(210, 297))).toEqual({ longPx: 297, shortPx: 210 });
    expect(quadSidesPx(quad(297, 210))).toEqual({ longPx: 297, shortPx: 210 });
  });

  it('cmPerPxWall usa só o lado horizontal: folha em pé achatada na vertical (inclinação)', () => {
    // 210 px de largura (21 cm) e só 280 px de altura (deveria ser 297): escala horizontal 0.1
    expect(cmPerPxWall(quad(210, 280))).toBeCloseTo(0.1, 6);
  });

  it('cmPerPxWall com a folha deitada usa o lado longo (horizontal)', () => {
    expect(cmPerPxWall(quad(297, 200))).toBeCloseTo(0.1, 6);
  });

  it('a4HorizontalPx é a média dos lados de cima e de baixo, em qualquer orientação', () => {
    expect(a4HorizontalPx(quad(210, 280))).toBeCloseTo(210, 6);
    expect(a4HorizontalPx(quad(297, 200))).toBeCloseTo(297, 6);
  });

  it('cmPerPxWallVertical usa o lado vertical (afetado pela inclinação)', () => {
    expect(cmPerPxWallVertical(quad(210, 280))).toBeCloseTo(29.7 / 280, 6);
    expect(cmPerPxWallVertical(quad(297, 210))).toBeCloseTo(0.1, 6);
  });

  it('cmPerPxWall of a 210x297 px quad is 0.1', () => {
    expect(cmPerPxWall(quad(210, 297))).toBeCloseTo(0.1, 6);
  });

  it('bodyScale applies the depth correction', () => {
    expect(bodyScale(0.1, DEFAULT_SETUP)).toBeCloseTo(0.085148, 5);
  });

  it('estimatedHeightCm uses the silhouette extent', () => {
    const mask = makeMask(100, 1200, (x, y) => x >= 40 && x < 60 && y >= 100 && y < 1100);
    expect(estimatedHeightCm(mask, 0.178)).toBeCloseTo(178, 0);
  });

  it('estimatedHeightCm is null for an empty mask', () => {
    expect(estimatedHeightCm(makeMask(10, 10, () => false), 0.1)).toBeNull();
  });
});
