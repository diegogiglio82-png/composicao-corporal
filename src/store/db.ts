import { deleteDB, openDB, type IDBPDatabase } from 'idb';
import type { Quad, Setup, Sex, View } from '../measure/types';
import type { PhotoMeasure } from '../measure/photo';
import type { SessionResult } from '../measure/session';

export interface ExifInfo { model: string | null; focalLength: number | null; width: number; height: number }
export interface Settings {
  sex: Sex; heightCm: number; birthDate: string; setup: Setup;
  waistRatio: number; waistRatioConfirmed: boolean;
  /** Tamanho de referência da A4 em px da foto normalizada: o lado HORIZONTAL da folha. */
  referenceA4LongPx: number | null; referenceExif: ExifInfo | null;
  /** Marca o formato da referência; ausente = formato antigo (lado maior), descartado na leitura. */
  referenceA4Kind?: 'horizontal';
}
export interface StoredPhoto {
  id: string; sessionId: string; view: View; source: 'capture' | 'import';
  phoneTiltDeg: number | null; exif: ExifInfo | null; a4: Quad | null; a4Manual: boolean;
}
export interface Session {
  id: string; date: string; createdAt: string; kind: 'normal' | 'travel' | 'test';
  photos: StoredPhoto[]; measures: PhotoMeasure[];
  result: SessionResult | null; failureReason: string | null; acceptedWithWarnings: boolean;
}
export interface ReferenceReading { id: string; date: string; time: string; bodyFatPct: number; device: string }

const DB_NAME = 'composicao-corporal';
const SETTINGS_KEY = 'main';

let dbPromise: Promise<IDBPDatabase> | null = null;

function db(): Promise<IDBPDatabase> {
  dbPromise ??= openDB(DB_NAME, 1, {
    upgrade(d) {
      d.createObjectStore('settings');
      d.createObjectStore('sessions', { keyPath: 'id' });
      d.createObjectStore('photos');
      d.createObjectStore('references', { keyPath: 'id' });
    },
  });
  return dbPromise;
}

/** Somente para testes: fecha a conexão em cache e apaga o banco. */
export async function resetDb(): Promise<void> {
  if (dbPromise) {
    (await dbPromise).close();
    dbPromise = null;
  }
  await deleteDB(DB_NAME);
}

export async function getSettings(): Promise<Settings | null> {
  const s = ((await (await db()).get('settings', SETTINGS_KEY)) as Settings | undefined) ?? null;
  if (!s || s.referenceA4Kind === 'horizontal') return s;
  // Referência no formato antigo (lado maior da folha): descarta uma vez; a próxima sessão
  // normal aceita define a nova, pelo lado horizontal.
  const migrated: Settings = { ...s, referenceA4LongPx: null, referenceA4Kind: 'horizontal' };
  await saveSettings(migrated);
  return migrated;
}

export async function saveSettings(s: Settings): Promise<void> {
  await (await db()).put('settings', s, SETTINGS_KEY);
}

export async function saveSession(s: Session): Promise<void> {
  await (await db()).put('sessions', s);
}

export async function getSession(id: string): Promise<Session | null> {
  return ((await (await db()).get('sessions', id)) as Session | undefined) ?? null;
}

export async function listSessions(): Promise<Session[]> {
  const all = (await (await db()).getAll('sessions')) as Session[];
  return all.sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
}

export async function deleteSession(id: string): Promise<void> {
  const d = await db();
  const s = (await d.get('sessions', id)) as Session | undefined;
  const tx = d.transaction(['sessions', 'photos'], 'readwrite');
  for (const p of s?.photos ?? []) tx.objectStore('photos').delete(p.id);
  tx.objectStore('sessions').delete(id);
  await tx.done;
}

export async function savePhotoBlob(id: string, blob: Blob): Promise<void> {
  await (await db()).put('photos', blob, id);
}

export async function deletePhotoBlob(id: string): Promise<void> {
  await (await db()).delete('photos', id);
}

export async function getPhotoBlob(id: string): Promise<Blob | null> {
  return ((await (await db()).get('photos', id)) as Blob | undefined) ?? null;
}

export async function saveReference(r: ReferenceReading): Promise<void> {
  await (await db()).put('references', r);
}

export async function listReferences(): Promise<ReferenceReading[]> {
  return (await (await db()).getAll('references')) as ReferenceReading[];
}

export async function requestPersistence(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.storage?.persist) return false;
  return navigator.storage.persist();
}
