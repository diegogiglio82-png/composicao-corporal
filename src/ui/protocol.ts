import { h } from './dom';

/** Textos do protocolo (do documento de design). */
export const PROTOCOL: { title: string; items: string[] }[] = [
  {
    title: 'Câmera do Samsung S24',
    items: [
      'Captura dentro do app: o app usa a câmera traseira principal (1x) com a maior resolução disponível.',
      'Ao importar da câmera Samsung: formato JPEG (desligue o HEIF), Otimizador de cena desligado, lente principal 1x, sem modo Retrato, sem filtros, resolução 12 MP.',
      'O app lê o EXIF e avisa se a distância focal ou a resolução mudarem.',
    ],
  },
  {
    title: 'Setup (casa e viagem, mesmo procedimento)',
    items: [
      'Celular em tripé ou apoio, câmera traseira, em pé (retrato), lente mais ou menos na altura do umbigo.',
      'Folha A4 colada na parede ao lado do corpo (não atrás), na altura do quadril, a pelo menos um palmo além da mão com os braços afastados, inteira visível.',
      'Se a parede for branca ou clara, cole a A4 sobre um papelão escuro maior ou contorne-a com fita isolante preta: o detector precisa de contraste.',
      'Distâncias medidas com a própria A4 (lado maior = 29,7 cm): calcanhares a 1 A4 da parede (≈ 30 cm), celular a 9 A4 da parede (≈ 2,67 m). Em casa, marque no chão de forma permanente.',
      'Parede lisa e contrastante com a pele; nada atrás do corpo; luz do teto, evitando luz lateral forte.',
      'Fora de casa, marque a sessão como "Viagem".',
      'O perfil é medido no plano da marca dos calcanhares: a profundidade absoluta tem um erro constante, que a calibração com a bioimpedância absorve.',
    ],
  },
  {
    title: 'Condição física',
    items: [
      'Mesmo dia da semana, ao acordar, depois do banheiro, em jejum, antes de treinar.',
      'Sempre a mesma roupa mínima e justa. Cabelo preso, pescoço livre.',
    ],
  },
  {
    title: 'Poses',
    items: [
      'Frente: pés na marca, braços afastados do tronco (~30°), olhar à frente, abdômen relaxado, expiração normal.',
      'Perfil (lado direito para a câmera): braços estendidos à frente na altura do ombro ou cruzados no peito, sem cobrir cintura e quadril; abdômen relaxado.',
      'Costas: como a frente, de costas. Só para comparação visual, não entra no cálculo.',
      'Recomendado: 3 fotos de frente e 3 de perfil por sessão.',
      'Na PRIMEIRA sessão, confirme a linha da cintura no resultado antes de fazer o teste de repetibilidade.',
    ],
  },
];

export const BIA_CONDITIONS: string[] = [
  'Faça uma sessão de fotos no mesmo dia, logo antes do exame, com o setup definitivo de casa.',
  'Jejum de 4 horas.',
  'Sem treino nas 12 horas anteriores.',
  'Sem álcool nas 24 horas anteriores.',
  'Bexiga vazia, sem excesso de água.',
];

/** Protocolo completo como blocos colapsáveis. */
export function protocolChecklist(): HTMLElement {
  return h('div', { class: 'protocol' },
    PROTOCOL.map((sec) => h('details', null,
      h('summary', null, sec.title),
      h('ul', null, sec.items.map((t) => h('li', null, t))),
    )),
  );
}
