# LivreAI — Direção visual e motion

## Conceito

**Obsidiana Editorial.** A interface deve parecer um instrumento de precisão com opinião:
superfícies de vidro escuro, tipografia editorial em marfim quente e um único sinal ácido
(verde-lima), usado onde existe decisão ou ação. A referência de acabamento é o trabalho de
produto da Linear, Vercel e dos estúdios premiados em galerias como Awwwards — não a estética
genérica de “app de IA” com gradientes roxos e cartões repetidos.

O produto vende liberdade e discrição. O visual traduz isso com:
- contraste forte e silêncio ao redor do conteúdo;
- composição assimétrica, com uma imagem arquitetônica como peça de arte;
- microdetalhes funcionais (rotação de setas, foco, estados de cópia, loading) em vez de
  animações decorativas por toda a página.

## Tokens de cor

Definidos em `src/index.css` (`@theme`).

| Papel | Token | Valor |
| --- | --- | --- |
| Fundo principal | `ink-950` | `#060809` |
| Fundo elevado | `ink-900` / `ink-850` | `#0a0d0f` / `#0e1214` |
| Texto principal | `paper` | `#f2eee4` |
| Texto secundário | `fog` | `#a4a79f` |
| Texto terciário | `dim` | `#858c86` |
| Sinal / ação | `acid` | `#c9f56f` |

- Nunca usar branco puro para texto. O marfim reduz o brilho e aquece o fundo quase preto.
- `acid` é reservado para ação, foco, dados positivos e destaque de storytelling. Não usar
  como cor de preenchimento de painéis inteiros, exceto no bloco de CTA final e no plano Pro.
- Superfícies elevadas usam fio de `1px` com baixa opacidade + sombras longas e suaves.
  O fio não deve parecer uma borda dura de wireframe.

## Tipografia

- **Display:** Instrument Serif (400) para títulos editoriais e números de destaque.
  Itálico é usado como acento, não como regra. Tracking negativo em tamanhos grandes.
- **Interface / corpo:** DM Sans. Títulos de componentes são sans com tracking levemente
  negativo; nunca competem com o display serif.
- **Técnico:** JetBrains Mono para labels, metadados, IDs, preços em detalhe e atalhos.
- Labels técnicos: `eyebrow` — mono, maiúsculas, `letter-spacing: 0.18em`, 11px.
- Corpo de texto fica em torno de 50–62ch. Títulos usam `text-wrap: balance`.

## Layout e superfícies

- Container principal: `max-width: 1440px`, padding lateral fluido
  (`clamp(1.25rem, 4vw, 3.5rem)`).
- A landing usa ritmo editorial: hero em 12 colunas, faixas de métricas sem cartões, linhas
  de diferenciais em lista numerada e um bloco de CTA em cor cheia.
- No workspace, o painel lateral usa 292px e o conteúdo respira em `max-width: 768px`.
- No admin, a navegação vira uma rail lateral no desktop e uma faixa horizontal no mobile.
- O fundo usa um grão estático global (`body::before`) e brilhos radiais discretos. Nada
  disso se move.

## Motion

A base segue as skills de design engineering de Emil Kowalski
(https://github.com/emilkowalski/skills), em especial `emil-design-eng`, `animate`,
`choreograph`, `review-animations` e `apple-design`.

### Tokens

```css
--ease-out: cubic-bezier(0.23, 1, 0.32, 1);
--ease-in-out: cubic-bezier(0.77, 0, 0.175, 1);
--ease-drawer: cubic-bezier(0.32, 0.72, 0, 1);
```

- Press feedback: 100–160ms (`scale(0.97)`).
- Dropdown / popover: 150–250ms, origem no gatilho.
- Modal e drawer: 200–500ms, origem central no modal.
- Marketing: 600–950ms, uma única vez por carregamento; nunca bloqueia interação.
- Animações de UI usam `transform` e `opacity`; `clip-path` e altura medida ficam para os
  casos previstos (revelação de imagem, acordeões).
- Não usar `transition: all`, `ease-in` em UI, nem entrada a partir de `scale(0)`.

### Onde existe movimento

- **Entrada do hero:** uma revelação editorial, com linhas mascaradas e pequenos atrasos
  não uniformes (100–265ms), seguida por imagem, texto e CTAs. É a única sequência de
  marketing com esse nível de elaboração.
- **Seções:** `Reveal` de uso único via IntersectionObserver, apenas opacidade + 18px de
  deslocamento. Atrasos de 60–160ms entre itens, nunca uniformes.
- **Botões:** escala de pressão de 160ms; setas deslizam 3px no hover apenas em
  `(hover: hover) and (pointer: fine)`.
- **Hero art:** paralaxe discreta com spring (≤18px), apenas com mouse e sem reduced motion.
- **Modais:** fade + `translateY` + `scale(0.97)` → 1, 380ms, `transform-origin: center`;
  saída mais curta. Esc fecha, foco fica preso no diálogo e volta ao gatilho ao fechar.
- **Dropdown de modelos:** fade + scale curto, `transform-origin: top left`, 180ms.
- **Mensagens do chat:** `@starting-style` para opacidade + 10px; streaming tem indicador
  funcional de digitação.
- **Loading e estados vazios:** spinner e esqueleto com pulso de opacidade. São feedback,
  não decoração.

### Reduced motion

Em `prefers-reduced-motion: reduce`, o movimento é removido, mas a compreensão é mantida:
- revelações viram fade de opacidade;
- linhas do hero aparecem imediatamente (sem translate);
- paralaxe, hovers com deslocamento e arrow shifts são desativados;
- modais usam apenas fade;
- scanners de loading mantêm um ícone estático;
- rolagem suave é desativada.

`prefers-reduced-transparency` solidifica vidros e scrims. `prefers-contrast: more` reforça
fios e textos secundários.

## Regras de interação

- Botões e itens clicáveis têm estado de pressão. O foco visível usa o sinal ácido; sobre
  superfícies ácidas (plano Pro, CTA final), o foco usa tinta escura para manter contraste.
- Hover de movimento é sempre condicionado a pointer fino. Hover de cor pode ser usado sem
  deslocamento.
- Modais não fazem parte do fluxo de teclado de alta frequência: animação completa com
  Escape, focus trap e retorno de foco.
- Ações de teclado nunca recebem animação adicional.
- Dados que o usuário precisa ler (KPIs, transações, distribuição de planos) não animam
  por estilo; apenas entram com o fade da seção e mudam de estado após ação explícita.

## Performance e acessibilidade

- Chat e Admin são carregados sob demanda com `React.lazy`; o bundle inicial não inclui
  `react-markdown` nem o console administrativo.
- A imagem do hero é importada pelo Vite (hash + preload correspondente), com dimensões
  intrínsecas para evitar layout shift.
- Contraste verificado para os pares principais: papel/fundo 17.3:1, fogo/fundo 8.2:1,
  dim/fundo 5.8:1, tinta/ácido 16.0:1.
- Labels de UI vêm limpos de emojis do catálogo via `cleanLabel`.

## Arquivos-chave

- `src/index.css` — tokens, classes de superfície, motion, estados de foco e reduced motion.
- `src/components/LandingPage.tsx` — direção editorial e composição da landing.
- `src/components/ui/Modal.tsx` — diálogo acessível com foco preso e retorno ao gatilho.
- `src/components/ChatWorkspace.tsx` — workspace de conversa.
- `src/components/AdminDashboard.tsx` — console administrativo.
- `src/components/AuthModal.tsx` / `PixCheckoutModal.tsx` — fluxos de acesso e pagamento.
