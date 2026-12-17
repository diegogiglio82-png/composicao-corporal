import { describe, it, expect, vi, beforeEach } from 'vitest';

const vision = vi.hoisted(() => ({
  initVision: vi.fn(async () => {}),
  analyzeImageRobust: vi.fn(async (): Promise<unknown> => null),
  toRGBAImage: vi.fn(),
}));
const store = vi.hoisted(() => ({
  getPhotoBlob: vi.fn(async (): Promise<Blob | null> => new Blob([new Uint8Array([1])])),
}));

vi.mock('../../src/vision/vision', () => vision);
vi.mock('../../src/vision/normalize', () => ({ normalizePhoto: vi.fn() }));
vi.mock('../../src/importer/exif', () => ({ readExif: vi.fn() }));
vi.mock('../../src/store/db', () => ({
  getPhotoBlob: store.getPhotoBlob,
  deletePhotoBlob: vi.fn(), listSessions: vi.fn(async () => []), savePhotoBlob: vi.fn(),
  saveSession: vi.fn(), saveSettings: vi.fn(),
}));

import { remeasureAll } from '../../src/ui/process';
import { DEFAULT_SETUP } from '../../src/measure/types';
import type { Session, Settings } from '../../src/store/db';
import type { PhotoMeasure } from '../../src/measure/photo';

const settings: Settings = {
  sex: 'M', heightCm: 175, birthDate: '1990-01-01', setup: DEFAULT_SETUP,
  waistRatio: 0.78, waistRatioConfirmed: true, referenceA4LongPx: null, referenceExif: null,
};

const validMeasure = { photoId: 'p1', view: 'front', valid: true, flags: [] } as unknown as PhotoMeasure;

function session(): Session {
  return {
    id: 's1', date: '2026-12-12', createdAt: '2026-12-12T08:00:00Z', kind: 'normal',
    photos: [{ id: 'p1', sessionId: 's1', view: 'front', source: 'import', phoneTiltDeg: null, exif: null, a4: null, a4Manual: false }],
    measures: [validMeasure], result: null, failureReason: null, acceptedWithWarnings: false,
  };
}

beforeEach(() => {
  vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ close() {} })));
  vision.initVision.mockReset().mockResolvedValue(undefined);
  vision.analyzeImageRobust.mockReset().mockResolvedValue(null);
  store.getPhotoBlob.mockReset().mockResolvedValue(new Blob([new Uint8Array([1])]));
});

describe('remeasureAll', () => {
  it('falha global do modelo propaga e preserva as medidas existentes', async () => {
    vision.initVision.mockRejectedValue(new Error('modelo não carregou'));
    const s = session();
    await expect(remeasureAll(s, settings)).rejects.toThrow('modelo não carregou');
    expect(s.measures).toEqual([validMeasure]);
  });

  it('foto ausente do armazenamento propaga e preserva as medidas', async () => {
    store.getPhotoBlob.mockResolvedValue(null);
    const s = session();
    await expect(remeasureAll(s, settings)).rejects.toThrow();
    expect(s.measures).toEqual([validMeasure]);
  });

  it('erro ao analisar uma foto vira medida inválida com motivo', async () => {
    vision.analyzeImageRobust.mockRejectedValue(new Error("pose quebrou"));
    const s = session();
    await remeasureAll(s, settings);
    expect(s.measures).toHaveLength(1);
    expect(s.measures[0].valid).toBe(false);
    expect((s.measures[0] as PhotoMeasure & { reason?: string }).reason).toContain('pose quebrou');
  });
});
