# Medição semanal de % de gordura por fotos — Design

Data: 2026-12-11 (revisado no mesmo dia: entrega como app no celular)

## Intenção e porquê

Acompanhar a **tendência** do % de gordura corporal semana a semana usando apenas fotos, com a maior acurácia possível. O usuário não tem acesso sistemático a balança nem fita métrica, então as medidas precisam sair das próprias fotos. O processo inteiro (fotografar, medir, ver o histórico) acontece **no celular**, para poder continuar durante viagens. Em ~2 semanas (por volta de 2026-12-25) haverá uma bioimpedância, que será usada como ponto de calibragem do valor absoluto.

O valor da ferramenta está na **consistência**: um erro sistemático (sempre para o mesmo lado) é aceitável, porque a calibragem absorve; um erro aleatório de semana para semana não é, porque esconde a tendência.

## Objetivos

- App no celular (Samsung Galaxy S24) que funciona em casa e em viagem.
- Captura **guiada** dentro do app: contorno da pose, verificação da A4, nível do celular, disparo automático.
- Alternativa: importar fotos tiradas pela câmera da Samsung.
- Medição automática: largura e profundidade de pescoço, cintura e quadril → circunferências estimadas → % de gordura.
- Calibragem com bioimpedância (1 ponto agora; mais pontos no futuro).
- Histórico com gráfico de tendência e média móvel; comparação visual lado a lado.
- Controle de qualidade que avisa quando uma sessão fugiu do padrão.

## Não-objetivos

- Valor absoluto "de laboratório". O absoluto vem da calibragem; a ferramenta mede variação.
- Estimativa de % por IA "olhando" a foto (classificação visual).
- Várias pessoas, contas, sincronização em nuvem, versão iPhone, publicação em loja de apps.
- Peso corporal, massa magra em kg (não há balança).

## Anti-objetivos (falha mesmo funcionando)

- Números que oscilam ±2 pontos entre semanas sem mudança real.
- Aceitar silenciosamente uma foto fora do padrão e gerar um número errado sem aviso.
- Enviar fotos ou medidas para qualquer servidor. O processamento é 100% no celular.

## Restrições

- Samsung Galaxy S24, Chrome para Android.
- Sem fita métrica nem balança.
- Precisa funcionar em lugares diferentes (viagem), com kit portátil: folha A4 + mini-tripé ou apoio improvisado.
- Dados de configuração (uma vez, no app): sexo, altura (cm), data de nascimento.
- Privacidade "simples": o app não envia nada; tudo bem fotos passarem por backup do celular/OneDrive.

## Abordagens consideradas

**Método de medição**

| | Abordagem | Trade-off |
|---|---|---|
| A | Só fotos, estimativa visual por IA | Simples, ruído alto. |
| B | Fotos + fita + peso, fórmulas validadas | Mais acurada, mas sem fita/balança disponíveis. |
| **C** | **Medição automática da silhueta nas fotos** | Sem equipamento; exige setup rigoroso. **Escolhida pelo usuário.** |

**Forma de entrega**

| | Abordagem | Trade-off |
|---|---|---|
| **A** | **Site instalável no celular (PWA)** | Sem loja, sem instalação no PC, entrega rápida; não trava lente/HDR da câmera. **Escolhida pelo usuário.** |
| B | App Android nativo | Controle total da câmera; muito mais trabalho, APK manual, risco de não ficar pronto até a bioimpedância. |
| C | Ferramenta no PC, celular só envia fotos | Não funciona viajando sem notebook. Descartada. |

## Hospedagem (decisão do Claude)

- **GitHub Pages**, conta GitHub do usuário (já autenticada nesta máquina). HTTPS grátis, necessário para câmera e instalação como app.
- No plano gratuito o repositório é **público**: o código fica visível, mas **nenhum dado ou foto** vai para lá (ficam só no celular). Compatível com a privacidade "simples".
- Funciona offline depois da primeira abertura (service worker + modelos de visão em cache), essencial em viagem.

## Protocolo de fotos

### Configuração da câmera (S24)
- Na captura dentro do app: a câmera traseira principal (1x) é escolhida pelo app; o app pede a maior resolução disponível e registra a resolução usada.
- Ao importar da câmera Samsung: formato **JPEG** (desligar HEIF), **Otimizador de cena desligado**, lente principal **1x**, sem modo Retrato, sem filtros, resolução 12 MP. O app lê o EXIF e avisa se distância focal ou resolução mudarem.

### Setup (casa e viagem, mesmo procedimento)
- Celular em tripé/apoio, câmera traseira, **retrato**, lente ~altura do umbigo.
- **Folha A4 colada na parede**, ao lado do corpo (não atrás), na altura do quadril, inteira visível.
- Distâncias medidas com a própria A4 (lado maior = 29,7 cm): calcanhares a **1 A4 da parede** (≈30 cm), celular a **9 A4 da parede** (≈2,67 m). Em casa, marcar no chão de forma permanente.
- Parede lisa e contrastante com a pele; sem objetos atrás do corpo; luz do teto do cômodo, evitando luz lateral forte.
- Sessões feitas fora do local de casa são marcadas como **"viagem"** (o usuário indica ou o app sugere quando a cena muda muito).

### Condição física
- Mesmo dia da semana, ao acordar, depois do banheiro, em jejum, antes de treinar.
- Mesma roupa mínima e justa (sempre a mesma peça). Cabelo preso, pescoço livre.

### Poses
1. **Frente**: pés na marca, braços afastados do tronco (~30°), olhar à frente, **abdômen relaxado**, expiração normal.
2. **Perfil** (lado direito para a câmera): braços estendidos à frente na altura do ombro ou cruzados no peito, sem cobrir cintura/quadril; abdômen relaxado.
3. **Costas**: como a frente, de costas. **Só comparação visual**, não entra no cálculo.

Recomendado: 3 fotos de frente e 3 de perfil por sessão.

### Bioimpedância (dia de calibragem)
- Sessão de fotos no mesmo dia, logo antes do exame, com o setup **definitivo** de casa.
- Exame: jejum de 4 h, sem treino nas 12 h anteriores, sem álcool nas 24 h, bexiga vazia, sem excesso de água.
- Registrar no app: % de gordura, aparelho/marca, horário.

## Fluxo no app

1. **Configuração inicial**: sexo, altura, data de nascimento; checklist do protocolo da câmera; instruções do setup com ilustrações.
2. **Nova sessão** → escolher "captura guiada" ou "importar fotos".
3. **Captura guiada** (por pose):
   - Visualização da câmera com contorno de referência da pose.
   - Checagens em tempo real: pessoa inteira no quadro; A4 detectada e com tamanho em pixels dentro da faixa esperada (comparado à referência de casa); celular nivelado e na vertical (sensor de orientação); pose correta (ombros/quadris nivelados, braços afastados na frente, perfil realmente de lado).
   - Indicações por texto grande e **voz/bipe** (o usuário está a ~2,7 m da tela).
   - Quando tudo estiver OK por ~1,5 s, contagem regressiva e disparo; tira 3 fotos seguidas.
4. **Processamento** no celular → tela de resultado com as linhas de medida desenhadas sobre a silhueta, valores e alertas. O usuário aceita, refaz ou exclui fotos.
5. **Histórico**, **comparação** e **calibragem** em abas próprias.

## Como a medição funciona

1. **Pose**: detectar pontos do corpo (ombros, quadris, nariz/orelhas) em frente e perfil.
2. **Silhueta**: segmentar pessoa vs fundo, gerando máscara binária.
3. **Escala (cm por pixel)**:
   - Detectar a A4 (com ajuste manual pelos 4 cantos quando a detecção falhar).
   - A A4 está no plano da parede; o corpo está mais perto da câmera. Corrigir a escala pela razão entre as distâncias câmera-parede e câmera-plano do corpo (valores do setup).
   - Altura do usuário (cabeça-pés na máscara) como **conferência**; divergência grande gera aviso.
4. **Níveis de medida** (linhas horizontais na máscara):
   - **Pescoço**: menor largura entre a linha dos ombros e o queixo/orelhas.
   - **Cintura**: homens, nível do umbigo (proporção fixa entre ombros e quadril, que o usuário confirma uma vez na primeira sessão); mulheres, menor largura entre costelas e crista ilíaca.
   - **Quadril** (mulheres; registrado também para homens como métrica auxiliar): maior largura/profundidade na região dos glúteos.
   - Cada medida = **mediana de várias linhas** numa faixa estreita em torno do nível.
5. **Circunferência**: largura (frente) + profundidade (perfil) → elipse → perímetro (aproximação de Ramanujan).
6. **Várias fotos por pose**: cada foto é medida; fotos reprovadas no controle de qualidade são descartadas; o valor da sessão é a **mediana** das válidas.
7. **% de gordura bruto** (fórmula da Marinha dos EUA, circunferências e altura em cm):
   - Homem: `495 / (1.0324 − 0.19077·log10(cintura − pescoço) + 0.15456·log10(altura)) − 450`
   - Mulher: `495 / (1.29579 − 0.35004·log10(cintura + quadril − pescoço) + 0.22100·log10(altura)) − 450`
8. **Calibragem**:
   - 1 ponto: `offset = bioimpedância − bruto` naquela data, aplicado a todas as sessões.
   - 2 pontos: offset médio. ≥ 3 pontos: regressão linear (ganho + offset).
   - Valores brutos sempre guardados; o calibrado é recalculado. Sessões sem calibragem aparecem como "não calibrado".

## Controle de qualidade (alertas por sessão)

- A4 ausente ou com tamanho em pixels > 3% diferente da referência de casa (em sessões "viagem" o limite é maior e serve para ajustar a escala, não para reprovar).
- Altura estimada > 2% diferente da configurada.
- Pose fora do padrão (inclinação, braços encostados, perfil girado).
- Celular fora do nível (mais que ~2°).
- Máscara irregular no nível de medida.
- Circunferência > 4% diferente da média das últimas 3 sessões → "confira a foto".
- O usuário pode aceitar mesmo com alerta; a sessão fica marcada.

## Histórico e visualização

- Gráfico: % calibrado por sessão (pontos), **média móvel de 3 semanas** (linha), marcadores de bioimpedância; sessões com alerta ou "viagem" com destaque diferente.
- Gráficos auxiliares de circunferências (cintura, pescoço, quadril).
- Comparação lado a lado de duas datas (frente/perfil/costas alinhados).
- Lista de sessões com excluir/reprocessar.

## Armazenamento e backup

- Tudo no celular (IndexedDB), fotos reduzidas (ex.: 1600 px de altura) + originais opcionalmente.
- **Exportar backup** em arquivo (ZIP com JSON + imagens) para a pasta Downloads ou compartilhar (ex.: para o OneDrive); **importar backup** para restaurar. Lembrete de backup após cada sessão. Pedir ao navegador armazenamento persistente.

## Fases

- **Fase 1, antes da bioimpedância (~2026-12-25):** app instalável e hospedado, configuração, protocolo, captura guiada + importação, pipeline de medição completo com imagens de conferência, controle de qualidade básico, armazenamento local + backup, e **teste de repetibilidade aprovado**.
- **Fase 2, depois:** calibragem, gráficos, média móvel, comparação lado a lado, refinamentos do modo viagem.
- Como originais e valores brutos ficam guardados, qualquer sessão pode ser reprocessada e calibrada depois.

## Validação antes do uso real

- Repetibilidade: 3 sessões no mesmo dia (sair e voltar à marca entre elas); variação do % bruto ≤ **0,7 ponto**. Se não, ajustar protocolo/algoritmo antes de confiar na tendência.
- Uma sessão "viagem" simulada em outro cômodo no mesmo dia, para estimar o ruído extra do modo viagem.
- Conferir visualmente as linhas de medida nas primeiras sessões.

## Decisões deixadas para quem constrói

- Bibliotecas de pose e segmentação no navegador (ex.: MediaPipe Tasks Vision) e como fazer cache offline.
- Algoritmo de detecção da A4 (inclusive em tempo real).
- Limites exatos dos alertas (valores acima são pontos de partida).
- Layout e estilo das telas.
- Formato do backup.
- Estrutura do repositório e da publicação no GitHub Pages.
