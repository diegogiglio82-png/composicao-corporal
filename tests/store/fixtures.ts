import type { Session, Settings, ReferenceReading } from '../../src/store/db';
import { DEFAULT_SETUP } from '../../src/measure/types';

export const settings: Settings = {
  sex: 'M', heightCm: 180, birthDate: '1990-05-01', setup: DEFAULT_SETUP,
  waistRatio: 0.8, waistRatioConfirmed: true, referenceA4LongPx: 420,
  referenceA4Kind: 'horizontal',
  referenceExif: { model: 'SM-S921B', focalLength: 6.3, width: 3000, height: 4000 },
};

export function makeSession(id: string, date: string, createdAt: string, photoIds: string[]): Session {
  return {
    id, date, createdAt, kind: 'normal',
    photos: photoIds.map((pid, i) => ({
      id: pid, sessionId: id, view: (['front', 'side', 'back'] as const)[i % 3], source: 'capture' as const,
      phoneTiltDeg: 0.5, exif: null,
      a4: [{ x: 1, y: 2 }, { x: 3, y: 2 }, { x: 3, y: 4 }, { x: 1, y: 4 }] as Session['photos'][number]['a4'],
      a4Manual: false,
    })),
    measures: [], result: null, failureReason: 'x', acceptedWithWarnings: false,
  };
}

export const reference: ReferenceReading = { id: 'r1', date: '2026-12-01', time: '07:30', bodyFatPct: 18.5, device: 'Balança' };

export function jpegBlob(seed: number): Blob {
  return new Blob([new Uint8Array([0xff, 0xd8, seed, seed + 1, 0xff, 0xd9])], { type: 'image/jpeg' });
}
