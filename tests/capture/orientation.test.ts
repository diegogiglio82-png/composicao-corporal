import { describe, expect, it } from 'vitest';
import { tiltFromGravity } from '../../src/capture/orientation';

const G = 9.81;
const rad = (deg: number) => (deg * Math.PI) / 180;

describe('tiltFromGravity', () => {
  it('upright portrait phone -> 0°', () => {
    expect(tiltFromGravity(0, G, 0)).toBeCloseTo(0, 9);
  });
  it('rolled 3° (sideways in the screen plane) -> ≈ 3°, either direction', () => {
    expect(tiltFromGravity(G * Math.sin(rad(3)), G * Math.cos(rad(3)), 0)).toBeCloseTo(3, 6);
    expect(tiltFromGravity(-G * Math.sin(rad(3)), G * Math.cos(rad(3)), 0)).toBeCloseTo(3, 6);
  });
  it('pitched 2° (towards or away from the user) -> ≈ 2°', () => {
    expect(tiltFromGravity(0, G * Math.cos(rad(2)), G * Math.sin(rad(2)))).toBeCloseTo(2, 6);
    expect(tiltFromGravity(0, G * Math.cos(rad(2)), -G * Math.sin(rad(2)))).toBeCloseTo(2, 6);
  });
  it('the sign of ay does not matter (platform conventions / upside down)', () => {
    expect(tiltFromGravity(0, -G, 0)).toBeCloseTo(0, 9);
    expect(tiltFromGravity(G * Math.sin(rad(3)), -G * Math.cos(rad(3)), 0)).toBeCloseTo(3, 6);
  });
  it('reports the larger of roll and pitch', () => {
    // roll 1°, pitch 4°
    const ay = G * Math.cos(rad(4)) * Math.cos(rad(1));
    const ax = G * Math.cos(rad(4)) * Math.sin(rad(1));
    const az = G * Math.sin(rad(4));
    expect(tiltFromGravity(ax, ay, az)).toBeCloseTo(4, 6);
  });
});
