import { exportBackup, importBackup } from '../store/backup';
import { listSessions, type Session } from '../store/db';
import { errorText, fmt, fmtDate, h, KIND_TEXT, messageBox, navigate } from './dom';
import { failureText, isProcessed, sessionHasAlerts, testVariations, todayLocal } from './logic';

/** Exporta o backup: compartilha o arquivo (ex.: OneDrive) quando possível, senão baixa. */
export async function exportBackupFile(): Promise<void> {
  const blob = await exportBackup();
  const name = `composicao-corporal-backup-${todayLocal()}.zip`;
  const file = new File([blob], name, { type: 'application/zip' });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: 'Backup Composição Corporal' });
      return;
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      // compartilhamento falhou: cai para o download
    }
  }
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function sessionRow(s: Session): HTMLElement {
  const status = s.result
    ? `${fmt(s.result.bodyFatRaw)}% bruto`
    : isProcessed(s) ? failureText(s.failureReason ?? '') : 'Incompleta';
  const alert = isProcessed(s) && (sessionHasAlerts(s) || s.acceptedWithWarnings);
  return h('li', null,
    h('button', {
      class: 'row',
      onclick: () => navigate(isProcessed(s) ? `/result/${s.id}` : `/new/${s.id}`),
    },
    h('span', { class: 'row-date' }, fmtDate(s.date)),
    h('span', { class: 'row-kind' }, KIND_TEXT[s.kind]),
    h('span', { class: s.result ? 'row-value' : 'row-fail' }, status),
    alert ? h('span', { class: 'row-alert', title: 'Sessão com alertas' }, '⚠') : null,
    ),
  );
}

export async function homeScreen(root: HTMLElement): Promise<void> {
  const sessions = await listSessions();
  const msg = messageBox();

  const importInput = h('input', { type: 'file', accept: '.zip,application/zip', hidden: true });
  importInput.addEventListener('change', async () => {
    const file = importInput.files?.[0];
    if (!file) return;
    try {
      const r = await importBackup(file);
      alert(`Backup importado: ${r.sessions} sessões, ${r.photos} fotos.`);
      navigate('/');
    } catch (err) {
      msg.show(errorText(err));
    }
  });

  const exportBtn = h('button', {
    onclick: async () => {
      exportBtn.disabled = true;
      msg.clear();
      try {
        await exportBackupFile();
      } catch (err) {
        msg.show(`Falha ao exportar: ${errorText(err)}`);
      } finally {
        exportBtn.disabled = false;
      }
    },
  }, 'Exportar backup');

  const variations = testVariations(sessions);

  root.append(
    h('header', { class: 'bar' },
      h('h1', null, 'Composição Corporal'),
      h('a', { href: '#/setup', class: 'bar-link' }, 'Configurar'),
    ),
    h('main', { class: 'page stack' },
      h('button', { class: 'primary big', onclick: () => navigate('/new') }, 'Nova sessão'),
      msg.el,
      variations.length > 0
        ? h('section', { class: 'card' },
          h('h2', null, 'Teste de repetibilidade'),
          h('ul', { class: 'plain' }, variations.map((v) => h('li', { class: v.ok ? 'ok' : 'bad' },
            `${fmtDate(v.date)} (${v.count} sessões): variação: ${fmt(v.variation, 2)} pontos (meta ≤ 0,7)`))),
        )
        : null,
      h('section', null,
        h('h2', null, 'Sessões'),
        sessions.length > 0
          ? h('ul', { class: 'sessions' }, sessions.map(sessionRow))
          : h('p', { class: 'hint' }, 'Nenhuma sessão ainda.'),
      ),
      h('button', { onclick: () => navigate('/reference') }, 'Registrar bioimpedância'),
      exportBtn,
      h('button', { onclick: () => importInput.click() }, 'Importar backup'),
      importInput,
      h('button', { onclick: () => navigate('/diagnostico') }, 'Diagnóstico'),
    ),
  );
}
