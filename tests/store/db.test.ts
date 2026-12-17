import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  resetDb, getSettings, saveSettings, saveSession, getSession, listSessions, deleteSession,
  savePhotoBlob, getPhotoBlob, deletePhotoBlob, saveReference, listReferences, requestPersistence, type Settings,
} from '../../src/store/db';
import { settings, makeSession, reference, jpegBlob } from './fixtures';

beforeEach(async () => { await resetDb(); });

describe('db', () => {
  it('settings: null quando vazio; salva e lê iguais', async () => {
    expect(await getSettings()).toBeNull();
    await saveSettings(settings);
    expect(await getSettings()).toEqual(settings);
  });

  it('sessão e referência: salva e lê iguais', async () => {
    const s = makeSession('s1', '2026-12-01', '2026-12-01T08:00:00Z', ['p1', 'p2']);
    await saveSession(s);
    expect(await getSession('s1')).toEqual(s);
    expect(await getSession('nope')).toBeNull();
    await saveReference(reference);
    expect(await listReferences()).toEqual([reference]);
  });

  it('listSessions ordena por date desc, depois createdAt desc', async () => {
    await saveSession(makeSession('a', '2026-12-01', '2026-12-01T08:00:00Z', []));
    await saveSession(makeSession('b', '2026-12-03', '2026-12-03T08:00:00Z', []));
    await saveSession(makeSession('c', '2026-12-03', '2026-12-03T09:00:00Z', []));
    expect((await listSessions()).map((s) => s.id)).toEqual(['c', 'b', 'a']);
  });

  it('deleteSession remove sessão e blobs das fotos', async () => {
    await saveSession(makeSession('s1', '2026-12-01', 't', ['p1', 'p2']));
    await saveSession(makeSession('s2', '2026-12-02', 't', ['p3']));
    for (const id of ['p1', 'p2', 'p3']) await savePhotoBlob(id, jpegBlob(1));
    await deleteSession('s1');
    expect(await getSession('s1')).toBeNull();
    expect(await getPhotoBlob('p1')).toBeNull();
    expect(await getPhotoBlob('p2')).toBeNull();
    expect(await getPhotoBlob('p3')).not.toBeNull();
  });

  it('deletePhotoBlob remove só o blob indicado (id inexistente não falha)', async () => {
    await savePhotoBlob('p1', jpegBlob(1));
    await savePhotoBlob('p2', jpegBlob(2));
    await deletePhotoBlob('p1');
    await deletePhotoBlob('nope');
    expect(await getPhotoBlob('p1')).toBeNull();
    expect(await getPhotoBlob('p2')).not.toBeNull();
  });

  it('requestPersistence retorna false sem navigator.storage.persist', async () => {
    expect(await requestPersistence()).toBe(false);
  });
  it('referência da A4 salva no formato antigo (lado maior) é descartada uma vez', async () => {
    const old = { ...settings, referenceA4LongPx: 500 } as Settings;
    delete (old as { referenceA4Kind?: string }).referenceA4Kind;
    await saveSettings(old);
    const s = await getSettings();
    expect(s?.referenceA4LongPx).toBeNull();
    expect(s?.referenceA4Kind).toBe('horizontal');
    await saveSettings({ ...s!, referenceA4LongPx: 350 });
    expect((await getSettings())?.referenceA4LongPx).toBe(350);
  });
});
