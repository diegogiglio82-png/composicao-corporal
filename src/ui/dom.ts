export type Child = Node | string | number | null | undefined | false;
export type Props = Record<string, unknown>;
/** Uma tela: desenha em `root` e pode devolver uma função de limpeza chamada ao sair da rota. */
export type Cleanup = () => void;
export type Screen = (root: HTMLElement, params: string[]) => void | Cleanup | Promise<void | Cleanup>;

/**
 * Cria um elemento. Props `onX` com função viram listeners; `class` vira className;
 * chaves que existem como propriedade do elemento (value, checked, disabled…) são atribuídas;
 * o resto vira atributo. null/undefined/false são ignorados.
 */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K, props?: Props | null, ...children: (Child | Child[])[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value === null || value === undefined || value === false) continue;
    if (key.startsWith('on') && typeof value === 'function') {
      el.addEventListener(key.slice(2).toLowerCase(), value as EventListener);
    } else if (key === 'class') {
      el.className = String(value);
    } else if (key in el && key !== 'list' && key !== 'style') {
      (el as unknown as Record<string, unknown>)[key] = value;
    } else {
      el.setAttribute(key, value === true ? '' : String(value));
    }
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : String(c));
  }
  return el;
}

/** Vai para a rota; se já estiver nela, redesenha a tela. */
export function navigate(path: string): void {
  if (location.hash === `#${path}`) window.dispatchEvent(new HashChangeEvent('hashchange'));
  else location.hash = `#${path}`;
}

/** Número em pt-BR com `digits` casas decimais. */
export function fmt(n: number, digits = 1): string {
  return n.toLocaleString('pt-BR', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

/** 'YYYY-MM-DD' → 'DD/MM/YYYY'. */
export function fmtDate(iso: string): string {
  const [y, m, d] = iso.split('-');
  return d && m && y ? `${d}/${m}/${y}` : iso;
}

export const KIND_TEXT = { normal: 'Normal', travel: 'Viagem', test: 'Teste' } as const;
export const VIEW_TEXT = { front: 'Frente', side: 'Perfil', back: 'Costas' } as const;

export function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** Evento disparado em `window` quando começa ou termina uma ação do executor (`createRunner`). */
export const BUSY_EVENT = 'app-busy-change';
let busyCount = 0;

/** Há alguma ação de tela (processar, salvar, remedir…) em andamento? */
export function isBusy(): boolean {
  return busyCount > 0;
}

function changeBusy(delta: 1 | -1): void {
  busyCount = Math.max(0, busyCount + delta);
  window.dispatchEvent(new Event(BUSY_EVENT));
}

export type MessageBox = ReturnType<typeof messageBox>;

/**
 * Executor de ações assíncronas da tela: desativa os controles de `root`, mostra `label` em
 * `progress`, mostra qualquer erro em `msg` e sempre reativa os controles no fim.
 */
export function createRunner(root: HTMLElement, progress: HTMLElement, msg: MessageBox) {
  return async (label: string, action: () => Promise<void>): Promise<void> => {
    const controls = [...root.querySelectorAll<HTMLButtonElement | HTMLInputElement | HTMLSelectElement>(
      'button, input, select')].filter((c) => !c.disabled);
    controls.forEach((c) => { c.disabled = true; });
    progress.textContent = label;
    progress.hidden = false;
    msg.clear();
    changeBusy(1);
    try {
      await action();
    } catch (err) {
      msg.show(errorText(err));
    } finally {
      controls.forEach((c) => { c.disabled = false; });
      progress.hidden = true;
      changeBusy(-1);
    }
  };
}

/** Parágrafo de mensagem (erro ou aviso) que pode ser atualizado depois. */
export function messageBox(): { el: HTMLParagraphElement; show(text: string, kind?: 'error' | 'info'): void; clear(): void } {
  const el = h('p', { class: 'msg', hidden: true });
  return {
    el,
    show(text, kind = 'error') {
      el.textContent = text;
      el.className = `msg msg-${kind}`;
      el.hidden = false;
    },
    clear() {
      el.hidden = true;
      el.textContent = '';
    },
  };
}
