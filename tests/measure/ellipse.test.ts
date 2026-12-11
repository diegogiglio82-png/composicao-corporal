import { describe, expect, it } from 'vitest';
import { ellipseCircumference } from '../../src/measure/ellipse';

describe('ellipseCircumference', () => {
  it('elipse 30x20', () => {
    expect(ellipseCircumference(30, 20)).toBeCloseTo(79.327, 2);
  });
  it('círculo = π·d', () => {
    expect(ellipseCircumference(20, 20)).toBeCloseTo(62.832, 2);
  });
});
