import './styles.css';
import { setupUpdatePrompt } from './pwa';
import { getSettings } from './store/db';
import { captureScreen } from './ui/capture';
import { diagnosticScreen } from './ui/diagnostic';
import { errorText, h, navigate, type Cleanup, type Screen } from './ui/dom';
import { homeScreen } from './ui/home';
import { referenceScreen } from './ui/reference';
import { resultScreen } from './ui/result';
import { newSessionScreen } from './ui/session-new';
import { setupScreen } from './ui/setup';

const ROUTES: [RegExp, Screen][] = [
  [/^\/$/, homeScreen],
  [/^\/setup$/, setupScreen],
  [/^\/new(?:\/([\w-]+))?$/, newSessionScreen],
  [/^\/capture\/([\w-]+)\/(front|side|back)$/, captureScreen],
  [/^\/result\/([\w-]+)$/, resultScreen],
  [/^\/reference$/, referenceScreen],
  [/^\/diagnostico$/, diagnosticScreen],
];

const app = document.getElementById('app') as HTMLElement;
let cleanup: Cleanup | null = null;

async function render(): Promise<void> {
  cleanup?.();
  cleanup = null;
  // Cada tela ganha um contêiner próprio: uma tela antiga ainda carregando escreve
  // num nó desconectado e pode checar `root.isConnected`.
  const root = h('div', { class: 'screen' });
  app.replaceChildren(root);
  window.scrollTo(0, 0);

  const path = location.hash.replace(/^#/, '') || '/';
  if (path !== '/setup' && path !== '/diagnostico' && !(await getSettings())) return navigate('/setup');
  if (!root.isConnected) return;

  const match = ROUTES.map(([re, screen]) => ({ m: re.exec(path), screen })).find((r) => r.m);
  if (!match?.m) return navigate('/');
  try {
    const result = await match.screen(root, match.m.slice(1).filter((p) => p !== undefined));
    if (typeof result !== 'function') return;
    if (root.isConnected) cleanup = result;
    else result();
  } catch (err) {
    root.append(h('main', { class: 'page' },
      h('p', { class: 'msg msg-error' }, `Erro: ${errorText(err)}`),
      h('a', { href: '#/' }, 'Voltar ao início')));
  }
}

window.addEventListener('hashchange', () => void render());
void render();
setupUpdatePrompt();
