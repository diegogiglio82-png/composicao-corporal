import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate';
import {
  getPhotoBlob, getSettings, listReferences, listSessions, saveReference, savePhotoBlob,
  saveSession, saveSettings, type ReferenceReading, type Session, type Settings,
} from './db';

interface BackupData {
  version: 1;
  settings: Settings | null;
  sessions: Session[];
  references: ReferenceReading[];
}

export async function exportBackup(): Promise<Blob> {
  const [settings, sessions, references] = await Promise.all([getSettings(), listSessions(), listReferences()]);
  const data: BackupData = { version: 1, settings, sessions, references };
  const files: Zippable = { 'data.json': strToU8(JSON.stringify(data)) };
  for (const s of sessions) {
    for (const p of s.photos) {
      const blob = await getPhotoBlob(p.id);
      if (blob) files[`photos/${p.id}.jpg`] = [new Uint8Array(await blob.arrayBuffer()), { level: 0 }];
    }
  }
  return new Blob([zipSync(files) as BlobPart], { type: 'application/zip' });
}

export async function importBackup(zip: Blob): Promise<{ sessions: number; photos: number }> {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(new Uint8Array(await zip.arrayBuffer()));
  } catch {
    throw new Error('Arquivo de backup inválido: não é um ZIP válido');
  }
  const raw = files['data.json'];
  if (!raw) throw new Error('Arquivo de backup inválido: data.json não encontrado');
  let data: BackupData;
  try {
    data = JSON.parse(strFromU8(raw)) as BackupData;
  } catch {
    throw new Error('Arquivo de backup inválido: data.json corrompido');
  }
  if (data.version !== 1 || !Array.isArray(data.sessions) || !Array.isArray(data.references)) {
    throw new Error('Arquivo de backup inválido: formato não reconhecido');
  }

  if (data.settings) await saveSettings(data.settings);
  for (const r of data.references) await saveReference(r);
  let photos = 0;
  for (const s of data.sessions) {
    await saveSession(s);
    for (const p of s.photos) {
      const bytes = files[`photos/${p.id}.jpg`];
      if (!bytes) continue;
      await savePhotoBlob(p.id, new Blob([bytes as BlobPart], { type: 'image/jpeg' }));
      photos++;
    }
  }
  return { sessions: data.sessions.length, photos };
}
