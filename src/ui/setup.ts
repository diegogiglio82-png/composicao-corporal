import { A4_LONG_CM, DEFAULT_SETUP, type Sex } from '../measure/types';
import { getSettings, requestPersistence, saveSettings, type Settings } from '../store/db';
import { errorText, fmt, h, messageBox, navigate } from './dom';
import { clearReferences, withReferencesForSetup } from './logic';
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

function referenceText(s: Settings | null): string {
  const a4 = s?.referenceA4LongPx != null ? `${fmt(s.referenceA4LongPx)} px (largura da folha na foto normalizada)` : 'ainda não definida';
  const exif = s?.referenceExif
    ? [s.referenceExif.model ?? 'modelo desconhecido',
      s.referenceExif.focalLength !== null ? `${fmt(s.referenceExif.focalLength)} mm` : null,
      s.referenceExif.width > 0 ? `${s.referenceExif.width}×${s.referenceExif.height}` : null].filter(Boolean).join(', ')
    : 'ainda não definida';
  return `A4 de referência: ${a4}. Câmera de referência: ${exif}.`;
}

export async function setupScreen(root: HTMLElement): Promise<void> {
  let current = await getSettings();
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
      h('p', { class: 'hint' },
        'O perfil é medido no plano da marca dos calcanhares, então a profundidade absoluta tem um '
        + 'erro constante, que a calibração com a bioimpedância absorve.'),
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
    const settings: Settings = withReferencesForSetup(current, {
      sex: sex.value as Sex, heightCm, birthDate: birth.value,
      setup: { cameraToWallCm, heelsToWallCm, bodyOffsetCm },
      waistRatio: current?.waistRatio ?? DEFAULT_WAIST_RATIO,
      waistRatioConfirmed: current?.waistRatioConfirmed ?? false,
      referenceA4LongPx: current?.referenceA4LongPx ?? null,
      referenceA4Kind: 'horizontal',
      referenceExif: current?.referenceExif ?? null,
    });
    try {
      await saveSettings(settings);
      await requestPersistence();
      navigate('/');
    } catch (err) {
      msg.show(`Não foi possível salvar: ${errorText(err)}`);
    }
  });

  const refMsg = messageBox();
  const refText = h('p', { class: 'hint' }, referenceText(current));
  const resetBtn = h('button', {
    type: 'button',
    onclick: async () => {
      if (!current || !confirm('Apagar a referência da A4 e da câmera? A próxima sessão normal aceita define novas.')) return;
      try {
        const cleared = clearReferences(current);
        await saveSettings(cleared);
        current = cleared;
        refText.textContent = referenceText(current);
        refMsg.show('Referências apagadas.', 'info');
      } catch (err) {
        refMsg.show(`Não foi possível apagar: ${errorText(err)}`);
      }
    },
  }, 'Redefinir referência da A4 e da câmera');
  resetBtn.disabled = !current;

  root.append(
    h('header', { class: 'bar' },
      current ? h('a', { href: '#/', class: 'back' }, '‹ Voltar') : null,
      h('h1', null, 'Configuração'),
    ),
    h('main', { class: 'page' },
      form,
      h('section', { class: 'card stack' },
        h('h2', null, 'Referências'),
        refText,
        h('p', { class: 'hint' }, 'Mudar a distância da câmera ou dos calcanhares apaga as referências ao salvar.'),
        resetBtn,
        refMsg.el,
      ),
      h('h2', null, 'Protocolo'),
      protocolChecklist(),
    ),
  );
}
