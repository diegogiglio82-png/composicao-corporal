/** Perímetro da elipse (aproximação de Ramanujan) a partir dos eixos completos. */
export function ellipseCircumference(widthCm: number, depthCm: number): number {
  const a = widthCm / 2;
  const b = depthCm / 2;
  return Math.PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b)));
}
