import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import {
  resetDb, saveSettings, getSettings, saveSession, listSessions, savePhotoBlob, getPhotoBlob,
  saveReference, listReferences,
} from '../../src/store/db';
import { exportBackup, importBackup } from '../../src/store/backup';
import { settings, makeSession, reference, jpegBlob } from './fixtures';

beforeEach(async () => { await resetDb(); });

const bytes = async (b: Blob | null) => new Uint8Array(await b!.arrayBuffer());

describe('backup', () => {
  it('round-trip: 2 sessões, 3 fotos, settings e referências', async () => {
    const s1 = makeSession('s1', '2026-12-01', '2026-12-01T08:00:00Z', ['p1', 'p2']);
    const s2 = makeSession('s2', '2026-12-02', '2026-12-02T08:00:00Z', ['p3']);
    await saveSettings(settings);
    await saveSession(s1); await saveSession(s2);
    await saveReference(reference);
    for (const [i, id] of ['p1', 'p2', 'p3'].entries()) await savePhotoBlob(id, jpegBlob(10 * (i + 1)));
    const before = await Promise.all(['p1', 'p2', 'p3'].map(async (id) => bytes(await getPhotoBlob(id))));

    const zip = await exportBackup();
    expect(zip.type).toBe('application/zip');
    await resetDb();
    expect(await listSessions()).toEqual([]);

    expect(await importBackup(zip)).toEqual({ sessions: 2, photos: 3 });
    expect(await listSessions()).toEqual([s2, s1]);
    expect(await getSettings()).toEqual(settings);
    expect(await listReferences()).toEqual([reference]);
    const after = await Promise.all(['p1', 'p2', 'p3'].map(async (id) => bytes(await getPhotoBlob(id))));
    expect(after).toEqual(before);
  });

  it('mescla por id: arquivo sobrescreve, outros são mantidos', async () => {
    await saveSession(makeSession('s1', '2026-12-01', 't', []));
    const zip = await exportBackup();
    await saveSession({ ...makeSession('s1', '2026-12-01', 't', []), failureReason: 'alterado' });
    await saveSession(makeSession('s9', '2026-12-09', 't', []));
    await importBackup(zip);
    const list = await listSessions();
    expect(list.map((s) => s.id).sort()).toEqual(['s1', 's9']);
    expect(list.find((s) => s.id === 's1')!.failureReason).toBe('x');
  });

  it('ZIP sem data.json lança erro em português', async () => {
    const zip = new Blob([zipSync({ 'foo.txt': strToU8('oi') }) as BlobPart], { type: 'application/zip' });
    await expect(importBackup(zip)).rejects.toThrow('Arquivo de backup inválido: data.json não encontrado');
  });
});
