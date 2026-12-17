import type { Landmarks } from '../measure/types';

/**
 * Rotação (graus, sentido horário) a aplicar no quadro da câmera para a pessoa ficar em pé.
 * Em alguns celulares (ex.: Galaxy S24 no Chrome) a câmera chega deitada (3060×2160) mesmo
 * com o aparelho em pé, e o sentido do giro não é informado: o app descobre pelo conteúdo.
 */
export type Rotation = 0 | 90 | 270;

const MIN_VISIBILITY = 0.5;
/** Rotação aceita depois de tantas detecções seguidas da pessoa em pé. */
const LOCK_AFTER = 3;
/** Do nariz aos tornozelos, a pessoa ocupa pelo menos esta fração da altura do quadro. */
const MIN_BODY_FRACTION = 0.2;

export function rotatedSize(width: number, height: number, rot: Rotation): { width: number; height: number } {
  return rot === 0 ? { width, height } : { width: height, height: width };
}

/** Vídeo em pé: nada a girar. Deitado: tenta os dois giros de 90° e, por último, nenhum. */
export function candidateRotations(videoW: number, videoH: number): Rotation[] {
  return videoW > videoH ? [90, 270, 0] : [0];
}

/** Pessoa visível e em pé no quadro: nariz acima do quadril, quadril acima dos tornozelos. */
export function isUprightPerson(lm: Landmarks | null, width: number, height: number): boolean {
  if (!lm || lm.length < 29) return false;
  // De perfil o lado de trás fica escondido: vale o ponto mais visível de cada par.
  const best = (a: number, b: number) => (lm[a].visibility >= lm[b].visibility ? lm[a] : lm[b]);
  const nose = lm[0];
  const hip = best(23, 24);
  const ankle = best(27, 28);
  if ([nose, hip, ankle].some((p) => p.visibility < MIN_VISIBILITY)) return false;
  const span = ankle.y - nose.y;
  return nose.y < hip.y && hip.y < ankle.y
    && span >= MIN_BODY_FRACTION * height
    && Math.abs(ankle.x - nose.x) < span // mais vertical que horizontal
    && width > 0;
}

/**
 * Escolhe a rotação do quadro: alterna entre os candidatos até ver a pessoa em pé
 * `LOCK_AFTER` vezes seguidas na mesma rotação, e então trava nela.
 */
export class RotationLock {
  private readonly candidates: Rotation[];
  private cycle = 0;
  private streakRot: Rotation | null = null;
  private streak = 0;
  private lockedRot: Rotation | null;

  constructor(videoW: number, videoH: number) {
    this.candidates = candidateRotations(videoW, videoH);
    this.lockedRot = this.candidates.length === 1 ? this.candidates[0] : null;
  }

  get locked(): boolean {
    return this.lockedRot !== null;
  }

  /** Rotação usada para mostrar a imagem: a travada ou, enquanto procura, o primeiro candidato. */
  display(): Rotation {
    return this.lockedRot ?? this.streakRot ?? this.candidates[0];
  }

  /** Rotação a testar neste quadro. */
  next(): Rotation {
    if (this.lockedRot !== null) return this.lockedRot;
    if (this.streakRot !== null) return this.streakRot;
    return this.candidates[this.cycle % this.candidates.length];
  }

  /** Resultado do teste de `rot`: a pessoa apareceu em pé ou não. */
  report(rot: Rotation, upright: boolean): void {
    if (this.lockedRot !== null) return;
    if (upright) {
      if (rot === this.streakRot) this.streak++;
      else { this.streakRot = rot; this.streak = 1; }
      if (this.streak >= LOCK_AFTER) this.lockedRot = rot;
      return;
    }
    if (rot === this.streakRot) { this.streakRot = null; this.streak = 0; }
    this.cycle++;
  }
}
