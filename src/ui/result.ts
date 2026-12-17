import type { PhotoMeasure } from '../measure/photo';
import type { SessionResult } from '../measure/session';
import type { Quad, View } from '../measure/types';
import { getSession, getSettings, saveSession, saveSettings, type Session, type Settings, type StoredPhoto } from '../store/db';
import { createRunner, errorText, fmt, fmtDate, h, KIND_TEXT, messageBox, navigate, VIEW_TEXT, type Cleanup } from './dom';
import { exportBackupFile } from './home';
import { failureText, FLAG_TEXT, isProcessed, photoDiagnostics, referenceA4FromSession, sessionHasAlerts } from './logic';
import { drawOverlay } from './overlay';
import { clearView, discardPhotos, finalizeSession, getAnalysis, loadBitmap, remeasureAll, remeasurePhoto } from './process';
import { a4Editor, waistPanel } from './result-tools';

/** Fotos cujo ajuste manual da A4 já foi aberto automaticamente (não reabrir a cada redesenho). */
const a4Prompted = new Set<string>();

const DRIFT_TEXT = 'Circunferência mais de 4% diferente da média das últimas 3 sessões: confira as fotos.';

function valuesTable(r: SessionResult): HTMLElement {
  const rows = [['Pescoço', 'neck'], ['Cintura', 'waist'], ['Quadril', 'hip']] as const;
  return h('table', { class: 'values' },
    h('thead', null, h('tr', null, h('th', null, ''), h('th', null, 'Largura'), h('th', null, 'Profund.'), h('th', null, 'Circunf.'))),
    h('tbody', null, rows.map(([label, k]) => h('tr', null,
      h('th', null, label),
      h('td', null, fmt(r.widths[k])), h('td', null, fmt(r.depths[k])), h('td', null, `${fmt(r.circumferences[k])} cm`),
    ))),
  );
}

export async function resultScreen(root: HTMLElement, params: string[]): Promise<Cleanup | void> {
  const [settings, session] = await Promise.all([getSettings(), getSession(params[0])]);
  if (!settings) return navigate('/setup');
  if (!session) return navigate('/');
  if (!isProcessed(session)) return navigate(`/new/${session.id}`);

  const bitmaps: ImageBitmap[] = [];
  const keep = (b: ImageBitmap) => { bitmaps.push(b); return b; };
  const msg = messageBox();
  const progress = h('p', { class: 'progress' }, 'Carregando fotos…');
  const main = h('main', { class: 'page stack' });
  const refresh = () => navigate(`/result/${session.id}`);

  const run = createRunner(root, progress, msg);
  /** Recalcula e salva a sessão, depois redesenha a tela. */
  const resave = async () => {
    await finalizeSession(session, settings);
    await saveSession(session);
    if (root.isConnected) refresh();
  };

  const r = session.result;
  const alerts = sessionHasAlerts(session);
  main.append(
    h('section', { class: 'card summary' },
      h('p', { class: 'hint' }, `${fmtDate(session.date)} · ${KIND_TEXT[session.kind]}`),
      r
        ? h('p', { class: 'bodyfat' }, `${fmt(r.bodyFatRaw)}%`, h('small', null, ' bruto'))
        : h('p', { class: 'fail' }, failureText(session.failureReason ?? '')),
      r?.sessionFlags.includes('drift') ? h('p', { class: 'warn' }, DRIFT_TEXT) : null,
      alerts ? h('p', { class: 'warn' }, '⚠ Há alertas nas fotos (veja abaixo).') : null,
      r ? valuesTable(r) : null,
    ),
    msg.el,
    progress,
  );

  const waistSlot = h('div');
  const photosEl = h('section', { class: 'stack' });
  const actions = h('section', { class: 'stack' },
    r
      ? h('button', { class: 'primary big', onclick: () => void run('Salvando…', accept) }, alerts ? 'Aceitar mesmo com alertas' : 'Aceitar')
      : null,
    h('div', { class: 'row-buttons' }, (['front', 'side', 'back'] as View[]).map((v) =>
      h('button', {
        onclick: () => void run('Salvando…', async () => {
          const removed = clearView(session, v);
          await saveSession(session);
          await discardPhotos(removed);
          navigate(`/new/${session.id}`);
        }),
      }, `Refazer ${VIEW_TEXT[v].toLowerCase()}`))),
  );
  main.append(waistSlot, photosEl, actions);

  const editor = h('div', { class: 'editor-host', hidden: true });
  root.append(
    h('header', { class: 'bar' }, h('a', { href: '#/', class: 'back' }, '‹ Início'), h('h1', null, 'Resultado')),
    main, editor,
  );

  const accept = async (): Promise<void> => {
    session.acceptedWithWarnings = sessionHasAlerts(session);
    await saveSession(session);
    if (settings.referenceA4LongPx === null && session.kind === 'normal') {
      const ref = referenceA4FromSession(session);
      if (ref !== null) await saveSettings({ ...settings, referenceA4LongPx: ref, referenceA4Kind: 'horizontal' });
    }
    actions.replaceChildren(
      h('div', { class: 'card highlight' },
        h('p', null, 'Sessão aceita. As fotos ficam só neste celular: faça um backup agora.'),
        h('button', {
          class: 'primary',
          onclick: () => void run('Exportando…', async () => {
            await exportBackupFile();
            navigate('/');
          }),
        }, 'Exportar backup'),
        h('button', { onclick: () => navigate('/') }, 'Agora não'),
      ),
    );
  };

  const openA4Editor = (photo: StoredPhoto, bitmap: ImageBitmap) => {
    const close = () => { editor.hidden = true; editor.replaceChildren(); };
    editor.replaceChildren(a4Editor(bitmap, (quad: Quad) => {
      close();
      void run('Remedindo…', async () => {
        const previous = { a4: photo.a4, a4Manual: photo.a4Manual };
        photo.a4 = quad;
        photo.a4Manual = true;
        try {
          await remeasurePhoto(session, settings, photo.id);
        } catch (err) {
          Object.assign(photo, previous); // falha geral: mantém a A4 anterior, coerente com a medida
          throw err;
        }
        await resave();
      });
    }, close));
    editor.hidden = false;
  };

  const photoCard = (photo: StoredPhoto, bitmap: ImageBitmap, measure: PhotoMeasure | null, mask: Parameters<typeof drawOverlay>[4]) => {
    const canvas = h('canvas', { class: 'photo' });
    drawOverlay(canvas, bitmap, measure, photo.a4, mask);
    const status = photo.view === 'back'
      ? h('p', { class: 'hint' }, 'Só para comparação visual')
      : h('p', { class: measure?.valid ? 'ok' : 'bad' }, measure?.valid ? 'Válida' : 'Descartada');
    const missingA4 = measure?.flags.includes('a4_missing') ?? false;
    return h('article', { class: 'card' },
      h('h3', null, `${VIEW_TEXT[photo.view]}${photo.a4Manual ? ' · A4 marcada à mão' : ''}`),
      canvas,
      status,
      measure?.reason ? h('p', { class: 'bad' }, measure.reason) : null,
      measure && measure.flags.length > 0 ? h('ul', { class: 'flags' }, measure.flags.map((f) => h('li', null, FLAG_TEXT[f]))) : null,
      measure && !measure.flags.includes('no_person') ? h('p', { class: 'hint diag' }, photoDiagnostics(measure)) : null,
      h('div', { class: 'row-buttons' },
        photo.view !== 'back' && !measure?.flags.includes('no_person')
          ? h('button', { class: missingA4 ? 'primary' : '', onclick: () => openA4Editor(photo, bitmap) },
            missingA4 ? 'Marcar A4 à mão' : 'Ajustar A4')
          : null,
        h('button', {
          class: 'danger',
          onclick: () => {
            if (!confirm('Excluir esta foto da sessão?')) return;
            void run('Recalculando…', async () => {
              session.photos = session.photos.filter((p) => p.id !== photo.id);
              session.measures = session.measures.filter((m) => m.photoId !== photo.id);
              await resave();
              await discardPhotos([photo.id]);
            });
          },
        }, 'Excluir foto'),
      ),
    );
  };

  const confirmWaist = async (s: Session, st: Settings, ratio: number) => {
    const previous = { waistRatio: st.waistRatio, waistRatioConfirmed: st.waistRatioConfirmed };
    st.waistRatio = ratio; // remeasureAll lê a proporção das configurações
    st.waistRatioConfirmed = true;
    try {
      await remeasureAll(s, st, (i, n) => { progress.textContent = `Remedindo foto ${i + 1} de ${n}…`; });
    } catch (err) {
      Object.assign(st, previous); // falha geral: nada foi trocado, volta ao estado anterior
      throw err;
    }
    await saveSettings(st);
    await resave();
  };

  // Fotos carregadas uma a uma (memória do celular).
  let missingA4: { photo: StoredPhoto; bitmap: ImageBitmap } | null = null;
  try {
    for (const [i, photo] of session.photos.entries()) {
      if (!root.isConnected) break;
      progress.textContent = `Carregando foto ${i + 1} de ${session.photos.length}…`;
      const bitmap = keep(await loadBitmap(photo.id));
      const analysis = photo.view === 'back' ? null : await getAnalysis(photo.id);
      const measure = session.measures.find((m) => m.photoId === photo.id) ?? null;
      if (!root.isConnected) break;
      photosEl.append(photoCard(photo, bitmap, measure, analysis?.mask ?? null));
      if (!missingA4 && measure?.flags.includes('a4_missing') && !a4Prompted.has(photo.id)) {
        missingA4 = { photo, bitmap };
      }

      const needsWaist = settings.sex === 'M' && !settings.waistRatioConfirmed;
      if (needsWaist && analysis && measure?.valid && measure.view === 'front' && measure.levels && !waistSlot.hasChildNodes()) {
        waistSlot.append(waistPanel(bitmap, measure, analysis, (ratio) =>
          void run('Remedindo…', () => confirmWaist(session, settings, ratio))));
      }
    }
    progress.hidden = true;
    // A foto sem A4 abre o ajuste manual uma vez (o usuário pode cancelar).
    if (missingA4 && root.isConnected) {
      a4Prompted.add(missingA4.photo.id);
      openA4Editor(missingA4.photo, missingA4.bitmap);
    }
  } catch (err) {
    msg.show(`Falha ao carregar as fotos: ${errorText(err)}`);
    progress.hidden = true;
  }

  return () => {
    bitmaps.forEach((b) => b.close());
  };
}
