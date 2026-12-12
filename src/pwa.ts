import { registerSW } from 'virtual:pwa-register';
import { BUSY_EVENT, h, isBusy } from './ui/dom';
import { shouldShowUpdateBanner } from './ui/logic';

/**
 * Registra o service worker em modo 'prompt': uma versão nova só entra quando o usuário toca
 * em "Atualizar". O aviso fica escondido durante a captura e enquanto algo está processando.
 */
export function setupUpdatePrompt(): void {
  let needRefresh = false;
  let updateSW: (reloadPage?: boolean) => Promise<void> = async () => {};
  const button = h('button', { type: 'button', class: 'primary' }, 'Atualizar');
  const banner = h('div', { class: 'update-banner', role: 'status', hidden: true },
    h('span', null, 'Nova versão disponível'), button);
  const sync = () => { banner.hidden = !shouldShowUpdateBanner(needRefresh, location.hash, isBusy()); };
  button.addEventListener('click', () => {
    if (!shouldShowUpdateBanner(needRefresh, location.hash, isBusy())) return;
    button.disabled = true;
    void updateSW(true);
  });
  document.body.append(banner);
  window.addEventListener('hashchange', sync);
  window.addEventListener(BUSY_EVENT, sync);
  updateSW = registerSW({
    onNeedRefresh() {
      needRefresh = true;
      sync();
    },
  });
}
