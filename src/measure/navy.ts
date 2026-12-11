import type { Sex } from './types';

function log10Checked(value: number, label: string): number {
  if (!(value > 0)) throw new Error(`Valor inválido para ${label}: ${value}`);
  return Math.log10(value);
}

/** Percentual de gordura pela fórmula da Marinha dos EUA (medidas em cm). */
export function navyBodyFat(
  sex: Sex,
  heightCm: number,
  neckCm: number,
  waistCm: number,
  hipCm?: number,
): number {
  const logHeight = log10Checked(heightCm, 'altura');
  if (sex === 'M') {
    const logWaistNeck = log10Checked(waistCm - neckCm, 'cintura - pescoço');
    return 495 / (1.0324 - 0.19077 * logWaistNeck + 0.15456 * logHeight) - 450;
  }
  if (hipCm === undefined) throw new Error('Quadril é obrigatório para sexo F');
  const logSum = log10Checked(waistCm + hipCm - neckCm, 'cintura + quadril - pescoço');
  return 495 / (1.29579 - 0.35004 * logSum + 0.221 * logHeight) - 450;
}
