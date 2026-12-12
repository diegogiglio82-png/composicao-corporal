import type { View } from '../measure/types';
import { deleteSession, getSession, getSettings, saveSession, saveSettings, type Session } from '../store/db';
import { errorText, h, KIND_TEXT, messageBox, navigate, VIEW_TEXT } from './dom';
import { todayLocal } from './logic';
import { addPhoto, clearView, finalizeSession } from './process';

const MAX_PHOTOS_PER_VIEW = 3;
const VIEWS: View[] = ['front', 'side', 'back'];

function viewSummary(session: Session | null, view: View): string {
  const photos = session?.photos.filter((p) => p.view === view) ?? [];
  if (photos.length === 0) return 'Nenhuma foto';
  const label = photos.length === 1 ? '1 foto' : `${photos.length} fotos`;
  if (view === 'back') return label;
  const ids = new Set(photos.map((p) => p.id));
  const valid = session!.measures.filter((m) => ids.has(m.photoId) && m.valid).length;
  return `${label} (${valid} válida${valid === 1 ? '' : 's'})`;
}

export async function newSessionScreen(root: HTMLElement, params: string[]): Promise<void> {
  const settings = await getSettings();
  if (!settings) return navigate('/setup');
  let session: Session | null = params[0] ? await getSession(params[0]) : null;
  if (params[0] && !session) return navigate('/new');

  const msg = messageBox();
  const progress = h('p', { class: 'progress', hidden: true });
  const buttons: HTMLButtonElement[] = [];
  const setBusy = (busy: boolean) => buttons.forEach((b) => { b.disabled = busy; });
  const button = (text: string, onclick: () => void, cls = '') => {
    const b = h('button', { type: 'button', class: cls, onclick });
    b.textContent = text;
    buttons.push(b);
    return b;
  };

  const date = h('input', { type: 'date', value: session?.date ?? todayLocal(), required: true });
  const kind = h('select', null,
    (Object.keys(KIND_TEXT) as Session['kind'][]).map((k) =>
      h('option', { value: k, selected: (session?.kind ?? 'normal') === k }, KIND_TEXT[k])),
  );
  const saveMeta = async () => {
    if (!session) return;
    session.date = date.value || session.date;
    session.kind = kind.value as Session['kind'];
    await saveSession(session);
  };
  date.addEventListener('change', saveMeta);
  kind.addEventListener('change', saveMeta);

  const ensureSession = async (): Promise<Session> => {
    session ??= {
      id: crypto.randomUUID(), date: date.value || todayLocal(), createdAt: new Date().toISOString(),
      kind: kind.value as Session['kind'], photos: [], measures: [],
      result: null, failureReason: null, acceptedWithWarnings: false,
    };
    await saveSession(session);
    return session;
  };

  const importPhotos = async (view: View, files: File[]) => {
    if (files.length === 0) return;
    msg.clear();
    if (files.length > MAX_PHOTOS_PER_VIEW) msg.show(`Só as ${MAX_PHOTOS_PER_VIEW} primeiras fotos foram usadas.`, 'info');
    const chosen = files.slice(0, MAX_PHOTOS_PER_VIEW);
    setBusy(true);
    progress.hidden = false;
    try {
      const s = await ensureSession();
      clearView(s, view);
      for (const [i, file] of chosen.entries()) {
        progress.textContent = `Processando ${VIEW_TEXT[view].toLowerCase()}: foto ${i + 1} de ${chosen.length}…`;
        await addPhoto(s, settings, { view, file, source: 'import', phoneTiltDeg: null });
      }
      await saveSession(s);
      await saveSettings(settings);
      navigate(`/new/${s.id}`);
    } catch (err) {
      msg.show(`Falha ao processar: ${errorText(err)}`);
      if (session) await saveSession(session);
      setBusy(false);
      progress.hidden = true;
    }
  };

  const viewSection = (view: View) => {
    const input = h('input', { type: 'file', accept: 'image/jpeg,image/*', multiple: true, hidden: true });
    input.addEventListener('change', () => void importPhotos(view, [...(input.files ?? [])]));
    return h('section', { class: 'card' },
      h('h2', null, VIEW_TEXT[view]),
      h('p', { class: 'hint' }, viewSummary(session, view)),
      h('div', { class: 'row-buttons' },
        button('Capturar', async () => {
          const s = await ensureSession();
          navigate(`/capture/${s.id}/${view}`);
        }),
        button('Importar', () => input.click()),
      ),
      input,
    );
  };

  const hasView = (v: View) => session?.photos.some((p) => p.view === v) ?? false;
  const resultBtn = button('Ver resultado', async () => {
    if (!session) return;
    setBusy(true);
    progress.hidden = false;
    progress.textContent = 'Calculando…';
    await saveMeta();
    await finalizeSession(session, settings);
    await saveSession(session);
    navigate(`/result/${session.id}`);
  }, 'primary big');
  resultBtn.hidden = !(hasView('front') && hasView('side'));

  root.append(
    h('header', { class: 'bar' },
      h('a', { href: '#/', class: 'back' }, '‹ Início'),
      h('h1', null, 'Nova sessão'),
    ),
    h('main', { class: 'page stack' },
      h('label', { class: 'field' }, 'Data', date),
      h('label', { class: 'field' }, 'Tipo', kind),
      VIEWS.map(viewSection),
      progress,
      msg.el,
      resultBtn,
      session
        ? button('Excluir sessão', async () => {
          if (!session || !confirm('Excluir esta sessão e suas fotos?')) return;
          await deleteSession(session.id);
          navigate('/');
        }, 'danger')
        : null,
    ),
  );
}
