import type { View } from '../measure/types';
import { deleteSession, getSession, getSettings, saveSession, type Session } from '../store/db';
import { createRunner, h, KIND_TEXT, messageBox, navigate, VIEW_TEXT } from './dom';
import { kindChangeNeedsRemeasure, todayLocal } from './logic';
import { finalizeSession, remeasureAll, replaceView } from './process';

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
  const run = createRunner(root, progress, msg);
  const button = (text: string, onclick: () => void, cls = '') => h('button', { type: 'button', class: cls, onclick }, text);

  const date = h('input', { type: 'date', value: session?.date ?? todayLocal(), required: true });
  const kind = h('select', null,
    (Object.keys(KIND_TEXT) as Session['kind'][]).map((k) =>
      h('option', { value: k, selected: (session?.kind ?? 'normal') === k }, KIND_TEXT[k])),
  );
  /**
   * Salva data/tipo. Entrar ou sair de 'viagem' muda o QC da A4, então as fotos são remedidas;
   * o novo tipo só fica valendo se a remedição der certo (senão volta ao anterior e mostra o erro).
   */
  const saveMeta = async () => {
    if (!session) return;
    const previousKind = session.kind;
    const nextKind = kind.value as Session['kind'];
    if (kindChangeNeedsRemeasure(previousKind, nextKind, session.measures.length > 0)) {
      session.kind = nextKind; // remeasureAll lê o tipo da sessão
      try {
        await remeasureAll(session, settings, (i, n) => { progress.textContent = `Remedindo foto ${i + 1} de ${n}…`; });
      } catch (err) {
        session.kind = previousKind;
        kind.value = previousKind;
        throw err;
      }
    }
    session.kind = nextKind;
    session.date = date.value || session.date;
    await saveSession(session);
  };
  date.addEventListener('change', () => void run('Salvando…', saveMeta));
  kind.addEventListener('change', () => void run('Salvando…', saveMeta));

  const ensureSession = async (): Promise<Session> => {
    session ??= {
      id: crypto.randomUUID(), date: date.value || todayLocal(), createdAt: new Date().toISOString(),
      kind: kind.value as Session['kind'], photos: [], measures: [],
      result: null, failureReason: null, acceptedWithWarnings: false,
    };
    await saveSession(session);
    return session;
  };

  const importPhotos = (view: View, files: File[]) => {
    if (files.length === 0) return;
    const chosen = files.slice(0, MAX_PHOTOS_PER_VIEW);
    void run('Processando…', async () => {
      const s = await ensureSession();
      await replaceView(s, settings, view, chosen.map((file) => ({ file, phoneTiltDeg: null })), 'import',
        (i, n) => { progress.textContent = `Processando ${VIEW_TEXT[view].toLowerCase()}: foto ${i + 1} de ${n}…`; });
      navigate(`/new/${s.id}`);
    }).then(() => {
      if (files.length > MAX_PHOTOS_PER_VIEW && msg.el.hidden) {
        msg.show(`Só as ${MAX_PHOTOS_PER_VIEW} primeiras fotos foram usadas.`, 'info');
      }
    });
  };

  const viewSection = (view: View) => {
    const input = h('input', { type: 'file', accept: 'image/jpeg,image/*', multiple: true, hidden: true });
    input.addEventListener('change', () => importPhotos(view, [...(input.files ?? [])]));
    return h('section', { class: 'card' },
      h('h2', null, VIEW_TEXT[view]),
      h('p', { class: 'hint' }, viewSummary(session, view)),
      h('div', { class: 'row-buttons' },
        button('Capturar', () => void run('Abrindo câmera…', async () => {
          const s = await ensureSession();
          navigate(`/capture/${s.id}/${view}`);
        })),
        button('Importar', () => input.click()),
      ),
      input,
    );
  };

  const hasView = (v: View) => session?.photos.some((p) => p.view === v) ?? false;
  const resultBtn = button('Ver resultado', () => void run('Calculando…', async () => {
    if (!session) return;
    await saveMeta();
    await finalizeSession(session, settings);
    await saveSession(session);
    navigate(`/result/${session.id}`);
  }), 'primary big');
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
        ? button('Excluir sessão', () => {
          if (!session || !confirm('Excluir esta sessão e suas fotos?')) return;
          const id = session.id;
          void run('Excluindo…', async () => {
            await deleteSession(id);
            navigate('/');
          });
        }, 'danger')
        : null,
    ),
  );
}
