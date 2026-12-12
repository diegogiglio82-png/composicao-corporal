import { saveReference } from '../store/db';
import { errorText, h, messageBox, navigate } from './dom';
import { todayLocal } from './logic';
import { BIA_CONDITIONS } from './protocol';

const pad = (n: number) => String(n).padStart(2, '0');

export function referenceScreen(root: HTMLElement): void {
  const now = new Date();
  const msg = messageBox();
  const date = h('input', { type: 'date', value: todayLocal(now), required: true });
  const time = h('input', { type: 'time', value: `${pad(now.getHours())}:${pad(now.getMinutes())}`, required: true });
  const pct = h('input', { type: 'number', inputMode: 'decimal', step: '0.1', min: '1', max: '70', required: true });
  const device = h('input', { type: 'text', placeholder: 'Ex.: InBody 270', required: true });

  const form = h('form', { class: 'stack' },
    h('label', { class: 'field' }, 'Data', date),
    h('label', { class: 'field' }, 'Hora', time),
    h('label', { class: 'field' }, '% de gordura', pct),
    h('label', { class: 'field' }, 'Aparelho / marca', device),
    msg.el,
    h('button', { type: 'submit', class: 'primary' }, 'Salvar'),
  );
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const bodyFatPct = Number(pct.value);
    if (!date.value || !time.value || !(bodyFatPct > 0) || !device.value.trim()) {
      msg.show('Preencha todos os campos.');
      return;
    }
    try {
      await saveReference({
        id: crypto.randomUUID(), date: date.value, time: time.value, bodyFatPct, device: device.value.trim(),
      });
      navigate('/');
    } catch (err) {
      msg.show(`Não foi possível salvar: ${errorText(err)}`);
    }
  });

  root.append(
    h('header', { class: 'bar' }, h('a', { href: '#/', class: 'back' }, '‹ Início'), h('h1', null, 'Bioimpedância')),
    h('main', { class: 'page stack' },
      h('section', { class: 'card' },
        h('h2', null, 'Condições do exame'),
        h('ul', null, BIA_CONDITIONS.map((t) => h('li', null, t))),
      ),
      form,
    ),
  );
}
