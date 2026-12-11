import { describe, expect, it } from 'vitest';
import { navyBodyFat } from '../../src/measure/navy';

describe('navyBodyFat', () => {
  it('calcula homem', () => {
    expect(navyBodyFat('M', 178, 38, 85)).toBeCloseTo(16.436, 2);
  });
  it('calcula mulher', () => {
    expect(navyBodyFat('F', 165, 32, 70, 95)).toBeCloseTo(24.856, 2);
  });
  it('lança se cintura <= pescoço', () => {
    expect(() => navyBodyFat('M', 178, 40, 39)).toThrow();
  });
  it('lança se mulher sem quadril', () => {
    expect(() => navyBodyFat('F', 165, 32, 70)).toThrow();
  });
});
