import { describe, expect, it } from 'vitest';
import {
  clearReferences, FAILURE_TEXT, FLAG_TEXT, failureText, isProcessed, kindChangeNeedsRemeasure, noPersonMeasure,
  photoDiagnostics, previousResults, referenceA4FromSession, sessionHasAlerts, shouldShowUpdateBanner, sortQuad, testVariations,
  todayLocal, waistRatioFromY, withExifFlag, withReferencesForSetup,
} from '../../src/ui/logic';
import type { PhotoMeasure } from '../../src/measure/photo';
import type { SessionResult } from '../../src/measure/session';
import type { QcFlag, Quad } from '../../src/measure/types';
import type { ExifInfo, Session, Settings, StoredPhoto } from '../../src/store/db';
import { DEFAULT_SETUP } from '../../src/measure/types';

function result(bodyFatRaw: number, waist = 80, scaleSource: SessionResult['scaleSource'] = { front: 'a4', side: 'a4' }): SessionResult {
  const t = { neck: 38, waist, hip: 95 };
  return {
    widths: t, depths: t, circumferences: t, bodyFatRaw,
    usedPhotoIds: [], discardedPhotoIds: [], sessionFlags: [], scaleSource,
  };
}

function session(id: string, date: string, createdAt: string, extra: Partial<Session> = {}): Session {
  return {
    id, date, createdAt, kind: 'normal', photos: [], measures: [],
    result: null, failureReason: null, acceptedWithWarnings: false, ...extra,
  };
}

function measure(photoId: string, view: 'front' | 'side', valid: boolean, flags: QcFlag[] = []): PhotoMeasure {
  return {
    photoId, view, levels: null, cmPerPx: null, neckCm: null, waistCm: null, hipCm: null, flags, valid,
    scaleSource: 'a4', a4LongPx: null, a4ShortPx: null, estimatedHeightCm: null,
  };
}

const rect = (x: number, y: number, w: number, h: number): Quad =>
  [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }];

function photo(id: string, view: StoredPhoto['view'], a4: Quad | null): StoredPhoto {
  return { id, sessionId: 's', view, source: 'import', phoneTiltDeg: null, exif: null, a4, a4Manual: false };
}

describe('todayLocal', () => {
  it('formata a data local como YYYY-MM-DD', () => {
    expect(todayLocal(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
    expect(todayLocal(new Date(2026, 11, 11, 0, 1))).toBe('2026-12-11');
  });
});

describe('sortQuad', () => {
  const expected: Quad = [{ x: 10, y: 20 }, { x: 110, y: 20 }, { x: 110, y: 160 }, { x: 10, y: 160 }];
  it('ordena 4 cantos tocados em qualquer ordem como TL, TR, BR, BL', () => {
    const [tl, tr, br, bl] = expected;
    expect(sortQuad([br, tl, bl, tr])).toEqual(expected);
    expect(sortQuad([bl, br, tr, tl])).toEqual(expected);
    expect(sortQuad([tr, bl, tl, br])).toEqual(expected);
  });
  it('funciona com quadrilátero levemente girado', () => {
    const tl = { x: 12, y: 18 }, tr = { x: 108, y: 25 }, br = { x: 102, y: 160 }, bl = { x: 6, y: 152 };
    expect(sortQuad([br, bl, tr, tl])).toEqual([tl, tr, br, bl]);
  });
});

describe('waistRatioFromY', () => {
  it('calcula (y − ombro)/(quadril − ombro)', () => {
    expect(waistRatioFromY(178, 100, 200)).toBeCloseTo(0.78);
    expect(waistRatioFromY(100, 100, 200)).toBe(0);
  });
  it('limita a [0, 1]', () => {
    expect(waistRatioFromY(50, 100, 200)).toBe(0);
    expect(waistRatioFromY(260, 100, 200)).toBe(1);
  });
});

describe('previousResults', () => {
  it('até 3 sessões anteriores com resultado (exceto teste e datas futuras), mais recente primeiro', () => {
    const cur = session('cur', '2026-12-10', '2026-12-10T08:00', { result: result(99) });
    const all = [
      session('a', '2026-11-01', '2026-11-01T08:00', { result: result(10) }),
      cur,
      session('b', '2026-11-08', '2026-11-08T08:00', { result: result(11) }),
      session('fail', '2026-12-01', '2026-12-01T08:00', { failureReason: 'no_valid_side' }),
      session('c', '2026-11-15', '2026-11-15T08:00', { result: result(12) }),
      session('d', '2026-11-15', '2026-11-15T09:00', { result: result(13) }),
      session('test', '2026-12-05', '2026-12-05T08:00', { kind: 'test', result: result(50) }),
      session('future', '2026-12-17', '2026-12-17T08:00', { result: result(60) }),
      session('travel', '2026-12-10', '2026-12-10T07:00', { kind: 'travel', result: result(14) }),
    ];
    expect(previousResults(all, cur).map((r) => r.bodyFatRaw)).toEqual([14, 13, 12]);
  });
  it('exclui sessões com escala pela altura em qualquer vista', () => {
    const cur = session('cur', '2026-12-10', '2026-12-10T08:00', { result: result(99) });
    const all = [
      cur,
      session('a', '2026-11-01', '2026-11-01T08:00', { result: result(10) }),
      session('hf', '2026-11-08', '2026-11-08T08:00', { result: result(11, 80, { front: 'height', side: 'a4' }) }),
      session('hs', '2026-11-09', '2026-11-09T08:00', { result: result(12, 80, { front: 'a4', side: 'height' }) }),
      session('b', '2026-11-10', '2026-11-10T08:00', { result: result(13) }),
    ];
    expect(previousResults(all, cur).map((r) => r.bodyFatRaw)).toEqual([13, 10]);
  });
  it('lista vazia quando não há outras sessões válidas', () => {
    const cur = session('cur', '2026-12-10', 't', { result: result(1) });
    expect(previousResults([cur], cur)).toEqual([]);
  });
});

describe('testVariations', () => {
  it('máx − mín do % bruto das sessões de teste do mesmo dia (≥ 2 com resultado)', () => {
    const all = [
      session('t1', '2026-12-10', '1', { kind: 'test', result: result(18.2) }),
      session('t2', '2026-12-10', '2', { kind: 'test', result: result(18.9) }),
      session('t3', '2026-12-10', '3', { kind: 'test', result: result(18.5) }),
      session('t4', '2026-12-10', '4', { kind: 'test', failureReason: 'no_valid_front' }),
      session('n1', '2026-12-10', '5', { kind: 'normal', result: result(30) }),
      session('t5', '2026-12-09', '6', { kind: 'test', result: result(20) }),
    ];
    const v = testVariations(all);
    expect(v).toHaveLength(1);
    expect(v[0].date).toBe('2026-12-10');
    expect(v[0].count).toBe(3);
    expect(v[0].variation).toBeCloseTo(0.7);
    expect(v[0].ok).toBe(true);
  });
  it('ok = false acima de 0,7 ponto', () => {
    const v = testVariations([
      session('t1', '2026-12-10', '1', { kind: 'test', result: result(18) }),
      session('t2', '2026-12-10', '2', { kind: 'test', result: result(18.8) }),
    ]);
    expect(v[0].ok).toBe(false);
  });
});

describe('referenceA4FromSession', () => {
  it('mediana do lado horizontal da A4 nas fotos de frente válidas', () => {
    const s = session('s', 'd', 't', {
      photos: [
        photo('f1', 'front', rect(0, 0, 400, 100)),
        photo('f2', 'front', rect(0, 0, 420, 100)),
        photo('f3', 'front', rect(0, 0, 410, 100)),
        photo('f4', 'front', rect(0, 0, 999, 100)), // inválida
        photo('p1', 'side', rect(0, 0, 500, 100)),
        photo('f5', 'front', null),
      ],
      measures: [
        measure('f1', 'front', true), measure('f2', 'front', true), measure('f3', 'front', true),
        measure('f4', 'front', false, ['height']), measure('p1', 'side', true), measure('f5', 'front', true, ['a4_missing']),
      ],
    });
    expect(referenceA4FromSession(s)).toBe(410);
  });
  it('null sem fotos de frente válidas com A4', () => {
    expect(referenceA4FromSession(session('s', 'd', 't'))).toBeNull();
  });
});

describe('withExifFlag', () => {
  const ref: ExifInfo = { model: 'SM-S921B', focalLength: 6.3, width: 3000, height: 4000 };
  it('acrescenta exif_changed como aviso sem invalidar', () => {
    const m = measure('f1', 'front', true);
    const out = withExifFlag(m, ref, { ...ref, focalLength: 2.2 });
    expect(out.flags).toEqual(['exif_changed']);
    expect(out.valid).toBe(true);
  });
  it('não muda nada sem referência, sem EXIF ou EXIF igual', () => {
    const m = measure('f1', 'front', true);
    expect(withExifFlag(m, null, ref)).toEqual(m);
    expect(withExifFlag(m, ref, null)).toEqual(m);
    expect(withExifFlag(m, ref, { ...ref })).toEqual(m);
  });
});

describe('sessionHasAlerts / isProcessed / textos', () => {
  it('alerta quando há flags de foto ou de sessão', () => {
    const clean = session('s', 'd', 't', { result: result(15), measures: [measure('f', 'front', true)] });
    expect(sessionHasAlerts(clean)).toBe(false);
    expect(sessionHasAlerts({ ...clean, measures: [measure('f', 'front', true, ['a4_missing'])] })).toBe(true);
    expect(sessionHasAlerts({ ...clean, result: { ...result(15), sessionFlags: ['drift'] } })).toBe(true);
  });
  it('processada quando tem resultado ou motivo de falha', () => {
    expect(isProcessed(session('s', 'd', 't'))).toBe(false);
    expect(isProcessed(session('s', 'd', 't', { failureReason: 'no_valid_side' }))).toBe(true);
    expect(isProcessed(session('s', 'd', 't', { result: result(1) }))).toBe(true);
  });
  it('todos os flags e motivos têm texto em português', () => {
    const flags: QcFlag[] = ['no_person', 'a4_missing', 'a4_size', 'height', 'tilt_pose',
      'arms_touching', 'side_rotated', 'phone_tilt', 'mask_irregular', 'exif_changed'];
    for (const f of flags) expect(FLAG_TEXT[f].length).toBeGreaterThan(3);
    expect(failureText('no_valid_front')).toBe(FAILURE_TEXT.no_valid_front);
    expect(failureText('erro qualquer')).toBe('erro qualquer');
  });
});

describe('noPersonMeasure', () => {
  it('foto inválida sem níveis nem medidas, com flag no_person', () => {
    expect(noPersonMeasure('p1', 'side')).toEqual({
      photoId: 'p1', view: 'side', levels: null, cmPerPx: null,
      neckCm: null, waistCm: null, hipCm: null, flags: ['no_person'], valid: false,
      scaleSource: 'height', a4LongPx: null, a4ShortPx: null, estimatedHeightCm: null,
    });
  });
  it('guarda o motivo quando a análise falhou', () => {
    expect(noPersonMeasure('p1', 'front', 'Falha: x').reason).toBe('Falha: x');
  });
});

describe('referências da A4 e da câmera', () => {
  const exif: ExifInfo = { model: 'SM-S921B', focalLength: 6.3, width: 3000, height: 4000 };
  const settings = (over: Partial<Settings> = {}): Settings => ({
    sex: 'M', heightCm: 178, birthDate: '1990-01-01', setup: DEFAULT_SETUP,
    waistRatio: 0.78, waistRatioConfirmed: true, referenceA4LongPx: 312, referenceExif: exif, ...over,
  });
  it('clearReferences apaga só a referência da A4 e o EXIF', () => {
    expect(clearReferences(settings())).toEqual(settings({ referenceA4LongPx: null, referenceExif: null }));
  });
  it('mudar a distância câmera–parede ou calcanhares–parede apaga as referências', () => {
    const prev = settings();
    const camera = settings({ setup: { ...DEFAULT_SETUP, cameraToWallCm: 250 } });
    const heels = settings({ setup: { ...DEFAULT_SETUP, heelsToWallCm: 25 } });
    expect(withReferencesForSetup(prev, camera)).toMatchObject({ referenceA4LongPx: null, referenceExif: null });
    expect(withReferencesForSetup(prev, heels)).toMatchObject({ referenceA4LongPx: null, referenceExif: null });
  });
  it('outras mudanças (ou primeira configuração) mantêm as referências', () => {
    const prev = settings();
    const next = settings({ heightCm: 180, setup: { ...DEFAULT_SETUP, bodyOffsetCm: 12 } });
    expect(withReferencesForSetup(prev, next)).toEqual(next);
    expect(withReferencesForSetup(null, next)).toEqual(next);
  });
});

describe('kindChangeNeedsRemeasure', () => {
  it('só quando entra ou sai de viagem (muda a tolerância da A4) e já há medidas', () => {
    expect(kindChangeNeedsRemeasure('normal', 'travel', true)).toBe(true);
    expect(kindChangeNeedsRemeasure('travel', 'test', true)).toBe(true);
    expect(kindChangeNeedsRemeasure('normal', 'test', true)).toBe(false);
    expect(kindChangeNeedsRemeasure('travel', 'travel', true)).toBe(false);
    expect(kindChangeNeedsRemeasure('normal', 'travel', false)).toBe(false);
  });
});

describe('shouldShowUpdateBanner', () => {
  it('só com versão nova, fora da captura e sem processamento em andamento', () => {
    expect(shouldShowUpdateBanner(true, '#/', false)).toBe(true);
    expect(shouldShowUpdateBanner(true, '', false)).toBe(true);
    expect(shouldShowUpdateBanner(true, '#/result/abc', false)).toBe(true);
    expect(shouldShowUpdateBanner(false, '#/', false)).toBe(false);
    expect(shouldShowUpdateBanner(true, '#/capture/abc/front', false)).toBe(false);
    expect(shouldShowUpdateBanner(true, '#/new/abc', true)).toBe(false);
  });
});

describe('photoDiagnostics', () => {
  it('altura estimada, origem da escala e lados da A4 em px', () => {
    const m = { ...measure('f', 'front', true), scaleSource: 'a4' as const, a4LongPx: 312.44, a4ShortPx: 220.91, estimatedHeightCm: 177.83 };
    expect(photoDiagnostics(m)).toBe('Altura estimada 177,8 cm · escala: A4 · A4 312,4 × 220,9 px');
  });
  it('sem A4: escala pela altura, sem altura estimada nem lados', () => {
    const m = { ...measure('f', 'front', true, ['a4_missing']), scaleSource: 'height' as const };
    expect(photoDiagnostics(m)).toBe('Altura estimada — · escala: altura · A4 —');
  });
});
