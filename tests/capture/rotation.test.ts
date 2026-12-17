import { describe, it, expect } from 'vitest';
import { candidateRotations, isUprightPerson, RotationLock, rotatedSize } from '../../src/capture/rotation';
import type { Landmarks } from '../../src/measure/types';

/** 33 pontos; nariz, quadris e tornozelos nas posições dadas, o resto num ponto neutro visível. */
function body(nose: [number, number], hips: [number, number], ankles: [number, number], vis = 0.9): Landmarks {
  const lm = Array.from({ length: 33 }, () => ({ x: 0, y: 0, visibility: vis }));
  lm[0] = { x: nose[0], y: nose[1], visibility: vis };
  lm[23] = { x: hips[0] - 10, y: hips[1], visibility: vis };
  lm[24] = { x: hips[0] + 10, y: hips[1], visibility: vis };
  lm[27] = { x: ankles[0] - 10, y: ankles[1], visibility: vis };
  lm[28] = { x: ankles[0] + 10, y: ankles[1], visibility: vis };
  return lm;
}

describe('rotatedSize', () => {
  it('troca largura e altura em 90° e 270°', () => {
    expect(rotatedSize(3060, 2160, 0)).toEqual({ width: 3060, height: 2160 });
    expect(rotatedSize(3060, 2160, 90)).toEqual({ width: 2160, height: 3060 });
    expect(rotatedSize(3060, 2160, 270)).toEqual({ width: 2160, height: 3060 });
  });
});

describe('candidateRotations', () => {
  it('vídeo em pé: só 0°', () => {
    expect(candidateRotations(2160, 3060)).toEqual([0]);
  });
  it('vídeo deitado: tenta 90°, 270° e por último 0°', () => {
    expect(candidateRotations(3060, 2160)).toEqual([90, 270, 0]);
  });
});

describe('isUprightPerson', () => {
  it('cabeça acima do quadril acima dos pés, ocupando boa parte da altura', () => {
    expect(isUprightPerson(body([200, 100], [200, 400], [200, 700]), 400, 800)).toBe(true);
  });
  it('de cabeça para baixo: não', () => {
    expect(isUprightPerson(body([200, 700], [200, 400], [200, 100]), 400, 800)).toBe(false);
  });
  it('deitado (corpo na horizontal): não', () => {
    expect(isUprightPerson(body([50, 400], [200, 400], [350, 400]), 400, 800)).toBe(false);
  });
  it('pontos pouco visíveis: não', () => {
    expect(isUprightPerson(body([200, 100], [200, 400], [200, 700], 0.2), 400, 800)).toBe(false);
  });
  it('de perfil: basta o lado visível de cada par (quadril, tornozelo)', () => {
    const lm = body([200, 100], [200, 400], [200, 700]);
    lm[24] = { ...lm[24], visibility: 0.1 };
    lm[28] = { ...lm[28], visibility: 0.1 };
    expect(isUprightPerson(lm, 400, 800)).toBe(true);
  });

  it('sem pose: não', () => {
    expect(isUprightPerson(null, 400, 800)).toBe(false);
  });
});

describe('RotationLock', () => {
  it('vídeo em pé: já começa travado em 0°', () => {
    const lock = new RotationLock(2160, 3060);
    expect(lock.locked).toBe(true);
    expect(lock.display()).toBe(0);
    expect(lock.next()).toBe(0);
  });

  it('alterna entre os candidatos até achar a pessoa em pé 3 vezes seguidas', () => {
    const lock = new RotationLock(3060, 2160);
    expect(lock.locked).toBe(false);
    expect(lock.display()).toBe(90);
    // 90° não mostra ninguém em pé; 270° mostra.
    const tries: number[] = [];
    for (let i = 0; i < 12 && !lock.locked; i++) {
      const r = lock.next();
      tries.push(r);
      lock.report(r, r === 270);
    }
    expect(lock.locked).toBe(true);
    expect(lock.display()).toBe(270);
    expect(lock.next()).toBe(270);
    expect(tries.slice(0, 3)).toEqual([90, 270, 270]);
  });

  it('uma falha no meio zera a contagem da rotação candidata', () => {
    const lock = new RotationLock(3060, 2160);
    lock.report(90, true);
    lock.report(90, true);
    lock.report(90, false);
    lock.report(90, true);
    expect(lock.locked).toBe(false);
    lock.report(90, true);
    lock.report(90, true);
    expect(lock.locked).toBe(true);
    expect(lock.display()).toBe(90);
  });
});
