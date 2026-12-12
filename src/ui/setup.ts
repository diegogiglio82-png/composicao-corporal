import { A4_LONG_CM, DEFAULT_SETUP, type Sex } from '../measure/types';
import { getSettings, requestPersistence, saveSettings, type Settings } from '../store/db';
import { errorText, fmt, h, messageBox, navigate } from './dom';
import { protocolChecklist } from './protocol';

const DEFAULT_WAIST_RATIO = 0.78;

function numberField(label: string, value: number, step: string, hint?: (v: number) => string) {
  const hintEl = h('small', { class: 'hint' });
  const input = h('input', { type: 'number', inputMode: 'decimal', step, min: '0', value: String(value), required: true });
  const update = () => { if (hint) hintEl.textContent = hint(Number(input.value) || 0); };
  input.addEventListener('input', update);
  update();
  return { input, el: h('label', { class: 'field' }, label, input, hintEl) };
}

const inSheets = (cm: number) => `≈ ${fmt(cm / A4_LONG_CM)} folhas A4 (lado maior)`;

export async function setupScreen(root: HTMLElement): Promise<void> {
  const current = await getSettings();
  const setup = current?.setup ?? DEFAULT_SETUP;
  const msg = messageBox();

  const sex = h('select', { required: true },
    h('option', { value: 'M', selected: current?.sex !== 'F' }, 'Masculino'),
    h('option', { value: 'F', selected: current?.sex === 'F' }, 'Feminino'),
  );
  const height = numberField('Altura (cm)', current?.heightCm ?? 170, '0.1');
  const birth = h('input', { type: 'date', value: current?.birthDate ?? '', required: true });
  const camera = numberField('Câmera até a parede (cm)', setup.cameraToWallCm, '0.1', inSheets);
  const heels = numberField('Calcanhares até a parede (cm)', setup.heelsToWallCm, '0.1', inSheets);
  const offset = numberField('Plano de medida à frente dos calcanhares (cm)', setup.bodyOffsetCm, '0.1');

  const form = h('form', { class: 'stack' },
    h('label', { class: 'field' }, 'Sexo', sex),
    height.el,
    h('label', { class: 'field' }, 'Data de nascimento', birth),
    h('fieldset', null,
      h('legend', null, 'Distâncias do setup'),
      h('p', { class: 'hint' }, 'Meça com a própria folha A4: o lado maior tem 29,7 cm.'),
      camera.el, heels.el, offset.el,
    ),
    msg.el,
    h('button', { type: 'submit', class: 'primary' }, 'Salvar'),
  );

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const values = [height, camera, heels, offset].map((f) => Number(f.input.value));
    if (values.some((v) => !(v > 0)) || !birth.value) {
      msg.show('Preencha todos os campos com valores positivos.');
      return;
    }
    const [heightCm, cameraToWallCm, heelsToWallCm, bodyOffsetCm] = values;
    if (heelsToWallCm + bodyOffsetCm >= cameraToWallCm) {
      msg.show('A câmera precisa estar mais longe da parede do que o corpo.');
      return;
    }
    const settings: Settings = {
      sex: sex.value as Sex, heightCm, birthDate: birth.value,
      setup: { cameraToWallCm, heelsToWallCm, bodyOffsetCm },
      waistRatio: current?.waistRatio ?? DEFAULT_WAIST_RATIO,
      waistRatioConfirmed: current?.waistRatioConfirmed ?? false,
      referenceA4LongPx: current?.referenceA4LongPx ?? null,
      referenceExif: current?.referenceExif ?? null,
    };
    try {
      await saveSettings(settings);
      await requestPersistence();
      navigate('/');
    } catch (err) {
      msg.show(`Não foi possível salvar: ${errorText(err)}`);
    }
  });

  root.append(
    h('header', { class: 'bar' },
      current ? h('a', { href: '#/', class: 'back' }, '‹ Voltar') : null,
      h('h1', null, 'Configuração'),
    ),
    h('main', { class: 'page' },
      form,
      h('h2', null, 'Protocolo'),
      protocolChecklist(),
    ),
  );
}
