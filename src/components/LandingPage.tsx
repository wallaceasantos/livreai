import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  BrainCircuit,
  Check,
  Crown,
  EyeOff,
  Gauge,
  Languages,
  Layers,
  Menu,
  PenLine,
  QrCode,
  Wind,
  X,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import {
  motion,
  useMotionTemplate,
  useMotionValue,
  useReducedMotion,
  useSpring,
} from 'motion/react';
import {
  hasPlanAccess,
  type ModelDefinition,
  type PlanDefinition,
  type PlanTier,
  type UserProfile,
} from '../shared/catalog';
import { BrandMark } from './ui/BrandMark';
import { Reveal } from './ui/Reveal';
import { cleanLabel } from '../lib/display';
import heroImage from '../assets/images/hero_livreai_architecture_1797206173823.jpg';

const HERO_IMAGE_PATH = heroImage;

interface LandingPageProps {
  plans: PlanDefinition[];
  models: ModelDefinition[];
  user: UserProfile | null;
  onStartChat: () => void;
  onSelectPaidPlan: (plan: PlanTier) => void;
  onOpenAuth: (mode: 'login' | 'register') => void;
}

const PLAN_LABELS: Record<PlanTier, string> = {
  FREE: 'Grátis',
  STARTER: 'Starter',
  PRO: 'Pro',
  VIP: 'VIP',
};

const FEATURES = [
  {
    index: '01',
    icon: QrCode,
    title: 'Pix em reais, sem cartão internacional',
    body: 'Escolha o pacote, escaneie o QR Code e receba os créditos em segundos. Sem dólar turismo, sem IOF escondido e sem assinatura que não dá para cancelar.',
  },
  {
    index: '02',
    icon: Languages,
    title: 'Português de verdade, sem jargão',
    body: 'Do primeiro prompt à última linha, tudo foi pensado para quem fala português. Modos objetivos, prompts prontos e respostas que não pedem tradução.',
  },
  {
    index: '03',
    icon: EyeOff,
    title: 'Privacidade que você pode ver',
    body: 'O histórico fica no seu navegador. Ative o Modo Fantasma para uma sessão sem gravação local e limpe tudo com um clique quando quiser.',
  },
  {
    index: '04',
    icon: Layers,
    title: 'Vários motores, nenhuma troca de aba',
    body: 'Compare modelos dentro do mesmo projeto e troque de motor sem abrir cinco contas. Se um provedor oscilar, o fallback automático assume a conversa.',
  },
];

const MODEL_VISUALS: Record<
  string,
  { icon: LucideIcon; span: string; order: number }
> = {
  'aimlapi/qwen4-35b-a3b-uncensored': {
    icon: Gauge,
    span: 'md:col-span-2 lg:col-span-2',
    order: 0,
  },
  'aimlapi/deepseek-v4.1-flash-uncensored': {
    icon: BrainCircuit,
    span: 'md:col-span-2 lg:col-span-2',
    order: 1,
  },
  'aimlapi/inkling-2-mini-uncensored': {
    icon: Wind,
    span: 'md:col-span-1 lg:col-span-1',
    order: 2,
  },
  'cognitivecomputations/dolphin-venice': {
    icon: PenLine,
    span: 'md:col-span-1 lg:col-span-1',
    order: 3,
  },
  'aimlapi/ergo-1.0-uncensored': {
    icon: Crown,
    span: 'md:col-span-2 lg:col-span-2',
    order: 4,
  },
};

const FALLBACK_MODEL_VISUAL = {
  icon: Layers,
  span: 'md:col-span-2 lg:col-span-2',
  order: 99,
} satisfies { icon: LucideIcon; span: string; order: number };

function statCellBorder(index: number): string {
  if (index === 0) return '';
  if (index === 1) return 'border-l';
  if (index === 2) return 'border-t border-l-0 lg:border-t-0 lg:border-l';
  return 'border-t border-l lg:border-t-0';
}

export function LandingPage({
  plans,
  models,
  user,
  onStartChat,
  onSelectPaidPlan,
  onOpenAuth,
}: LandingPageProps) {
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const scrolledRef = useRef(false);

  const reduceMotion = useReducedMotion();
  const rawX = useMotionValue(0);
  const rawY = useMotionValue(0);
  const springX = useSpring(rawX, { stiffness: 120, damping: 22, mass: 0.6 });
  const springY = useSpring(rawY, { stiffness: 120, damping: 22, mass: 0.6 });
  const heroArtTransform = useMotionTemplate`translate3d(${springX}px, ${springY}px, 0) scale(1.04)`;

  const availableModels = models.filter((model) => model.enabled);
  const displayModels = availableModels.length > 0 ? availableModels : models;
  const engineCount = String(displayModels.length).padStart(2, '0');
  const engineNoun = displayModels.length === 1 ? 'motor' : 'motores';

  const orderedModels = [...displayModels].sort((a, b) => {
    const orderA = MODEL_VISUALS[a.id]?.order ?? FALLBACK_MODEL_VISUAL.order;
    const orderB = MODEL_VISUALS[b.id]?.order ?? FALLBACK_MODEL_VISUAL.order;
    return orderA - orderB;
  });

  const stats = [
    {
      label: 'Motores',
      value: engineCount,
      description: 'em uma única conta, com fallback automático',
    },
    {
      label: 'Idioma',
      value: 'PT-BR',
      description: 'do prompt à resposta, sem tradução no meio',
    },
    {
      label: 'Pagamento',
      value: 'Pix',
      description: 'em reais, sem cartão internacional',
    },
    {
      label: 'Histórico',
      value: 'Local',
      description: 'no seu navegador, com Modo Fantasma',
    },
  ];

  useEffect(() => {
    let frame = 0;

    function onScroll() {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        const next = window.scrollY > 16;
        if (next !== scrolledRef.current) {
          scrolledRef.current = next;
          setScrolled(next);
        }
      });
    }

    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      window.removeEventListener('scroll', onScroll);
    };
  }, []);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setMobileMenuOpen(false);
    }
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [mobileMenuOpen]);

  useEffect(() => {
    const media = window.matchMedia('(min-width: 768px)');
    function handleChange(event: MediaQueryListEvent) {
      if (event.matches) setMobileMenuOpen(false);
    }
    media.addEventListener('change', handleChange);
    return () => media.removeEventListener('change', handleChange);
  }, []);

  // The mobile menu is a full-screen sheet; keep the page behind it still.
  useEffect(() => {
    if (!mobileMenuOpen) return;
    const { overflow, paddingRight } = document.body.style;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = overflow;
      document.body.style.paddingRight = paddingRight;
    };
  }, [mobileMenuOpen]);

  function handleHeroPointerMove(event: React.PointerEvent<HTMLDivElement>) {
    if (event.pointerType !== 'mouse' || reduceMotion) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width - 0.5;
    const y = (event.clientY - rect.top) / rect.height - 0.5;
    rawX.set(x * -16);
    rawY.set(y * -12);
  }

  function handleHeroPointerLeave() {
    rawX.set(0);
    rawY.set(0);
  }

  function handleSpotlight(event: React.PointerEvent<HTMLElement>) {
    if (event.pointerType !== 'mouse') return;
    const rect = event.currentTarget.getBoundingClientRect();
    event.currentTarget.style.setProperty('--spot-x', `${event.clientX - rect.left}px`);
    event.currentTarget.style.setProperty('--spot-y', `${event.clientY - rect.top}px`);
  }

  function closeMobileMenu() {
    setMobileMenuOpen(false);
  }

  return (
    <div id="topo" className="page-stage bg-stage min-h-dvh text-paper">
      <header
        className={`sticky top-0 z-50 border-b transition-[background-color,border-color] duration-300 ${
          mobileMenuOpen
            ? 'border-white/10 bg-ink-950'
            : scrolled
              ? 'border-white/10 bg-ink-950/80 backdrop-blur-xl'
              : 'border-transparent bg-transparent'
        }`}
      >
        <div className="container-page flex h-[72px] items-center justify-between gap-4">
          <a
            href="#topo"
            aria-label="LivreAI — ir para o topo"
            onClick={closeMobileMenu}
            className="shrink-0 rounded-sm"
          >
            <BrandMark />
          </a>

          <nav
            aria-label="Navegação principal"
            className="hidden items-center gap-8 md:flex"
          >
            <a href="#diferenciais" className="nav-link">
              Diferenciais
            </a>
            <a href="#motores" className="nav-link">
              Motores
            </a>
            <a href="#planos" className="nav-link">
              Planos
            </a>
          </nav>

          <div className="hidden items-center gap-2 md:flex">
            {!user && (
              <button
                type="button"
                onClick={() => onOpenAuth('login')}
                className="btn btn-quiet"
              >
                Entrar
              </button>
            )}
            <button type="button" onClick={onStartChat} className="btn btn-primary btn-sm">
              {user ? 'Abrir o chat' : 'Testar grátis'}
              <ArrowUpRight className="btn-arrow h-3.5 w-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => setMobileMenuOpen((open) => !open)}
            aria-label={mobileMenuOpen ? 'Fechar menu' : 'Abrir menu'}
            aria-expanded={mobileMenuOpen}
            aria-controls="mobile-nav"
            className="icon-btn md:hidden"
          >
            {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
        </div>

        <div
          id="mobile-nav"
          data-open={mobileMenuOpen}
          aria-hidden={!mobileMenuOpen}
          className="mobile-nav fixed inset-x-0 bottom-0 top-[73px] z-40 md:hidden"
        >
          <div className="h-full bg-ink-950">
            <div className="container-page flex h-full flex-col overflow-y-auto py-5">
              <nav aria-label="Navegação móvel" className="flex flex-col">
                {[
                  ['01', 'Diferenciais', '#diferenciais'],
                  ['02', 'Motores', '#motores'],
                  ['03', 'Planos', '#planos'],
                ].map(([number, label, href]) => (
                  <a
                    key={href}
                    href={href}
                    onClick={closeMobileMenu}
                    className="flex items-baseline justify-between border-b border-white/10 py-4"
                  >
                    <span className="font-display text-[2rem] leading-none tracking-[-0.025em] text-paper">
                      {label}
                    </span>
                    <span className="font-mono text-[0.62rem] tracking-[0.16em] text-dim">
                      {number}
                    </span>
                  </a>
                ))}
              </nav>

              <div className="mt-6 grid gap-2">
                <button
                  type="button"
                  onClick={() => {
                    closeMobileMenu();
                    onStartChat();
                  }}
                  className="btn btn-primary w-full"
                >
                  {user ? 'Abrir o chat' : 'Testar grátis — 10 mensagens'}
                  <ArrowUpRight className="btn-arrow h-4 w-4" />
                </button>
                {!user && (
                  <button
                    type="button"
                    onClick={() => {
                      closeMobileMenu();
                      onOpenAuth('login');
                    }}
                    className="btn btn-secondary w-full"
                  >
                    Entrar na conta
                  </button>
                )}
              </div>

              <div className="mt-auto pt-10">
                <p
                  aria-hidden="true"
                  className="font-display text-[3.6rem] leading-[0.82] tracking-[-0.04em] text-paper/[0.07]"
                >
                  Pergunte
                  <br />
                  <em>livre.</em>
                </p>
                <p className="mt-6 font-mono text-[0.58rem] uppercase tracking-[0.16em] text-dim">
                  LivreAI · IA sem censura · PT-BR
                </p>
              </div>
            </div>
          </div>
        </div>
      </header>

      <main inert={mobileMenuOpen}>
        <section className="relative overflow-hidden">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 -z-10 bg-grid opacity-70"
          />
          <div className="container-page pt-12 pb-12 sm:pt-16 lg:pt-16 lg:pb-16">
            <div className="grid grid-cols-1 gap-12 lg:grid-cols-12 lg:items-stretch lg:gap-10">
              <div className="flex flex-col justify-between lg:col-span-7">
                <div>
                  <p className="hero-fade eyebrow flex flex-wrap items-center gap-x-3 gap-y-2">
                    <span className="acid-dot" aria-hidden="true" />
                    <span>IA sem censura</span>
                    <span className="hidden text-dim sm:inline" aria-hidden="true">
                      /
                    </span>
                    <span>100% em português</span>
                    <span className="hidden text-dim sm:inline" aria-hidden="true">
                      /
                    </span>
                    <span>Pix em reais</span>
                  </p>

                  <h1 className="display-xl mt-7 text-[clamp(2.6rem,6.7vw,6.4rem)] text-paper">
                    <span className="sr-only">
                      As melhores IAs sem censura, em português e no Pix.
                    </span>
                    <span aria-hidden="true" className="block">
                      <span className="hero-line">
                        <span
                          className="hero-line-inner"
                          style={{ '--line-delay': '100ms' } as React.CSSProperties}
                        >
                          As melhores IAs
                        </span>
                      </span>
                      <span className="hero-line">
                        <span
                          className="hero-line-inner italic text-acid"
                          style={{ '--line-delay': '155ms' } as React.CSSProperties}
                        >
                          sem censura,
                        </span>
                      </span>
                      <span className="hero-line">
                        <span
                          className="hero-line-inner"
                          style={{ '--line-delay': '210ms' } as React.CSSProperties}
                        >
                          em português
                        </span>
                      </span>
                      <span className="hero-line">
                        <span
                          className="hero-line-inner"
                          style={{ '--line-delay': '265ms' } as React.CSSProperties}
                        >
                          e no Pix.
                        </span>
                      </span>
                    </span>
                  </h1>

                  <p
                    className="hero-fade body-copy mt-6 max-w-[54ch] text-[0.98rem] sm:text-[1.06rem]"
                    style={{ '--hero-delay': '360ms' } as React.CSSProperties}
                  >
                    Os melhores motores abertos em um só lugar, respostas diretas em português e
                    privacidade real com Modo Fantasma. Pague no Pix, em reais — sem cartão
                    internacional e sem configuração de servidores.
                  </p>

                  <div
                    className="hero-fade mt-8 flex flex-wrap items-center gap-3"
                    style={{ '--hero-delay': '450ms' } as React.CSSProperties}
                  >
                    <button
                      type="button"
                      onClick={onStartChat}
                      className="btn btn-primary btn-lg"
                    >
                      Testar grátis
                      <span className="font-mono text-[0.58rem] font-medium uppercase tracking-[0.14em] opacity-60">
                        10 mensagens
                      </span>
                      <ArrowUpRight className="btn-arrow h-4 w-4" />
                    </button>
                    <a href="#planos" className="btn btn-secondary btn-lg">
                      Ver planos
                      <ArrowRight className="btn-arrow h-4 w-4" />
                    </a>
                  </div>

                  <p
                    className="hero-fade mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[0.62rem] uppercase tracking-[0.12em] text-dim"
                    style={{ '--hero-delay': '520ms' } as React.CSSProperties}
                  >
                    <span>Sem cartão</span>
                    <span aria-hidden="true">·</span>
                    <span>Pix quando quiser mais</span>
                    <span aria-hidden="true">·</span>
                    <span>Feito no Brasil</span>
                  </p>
                </div>
              </div>

              <div
                className="hero-fade h-full lg:col-span-5"
                style={{ '--hero-delay': '300ms' } as React.CSSProperties}
              >
                <figure className="flex h-full flex-col">
                  <div
                    className="hero-frame h-[450px] sm:h-[540px] lg:h-full lg:min-h-[580px]"
                    onPointerMove={handleHeroPointerMove}
                    onPointerLeave={handleHeroPointerLeave}
                  >
                    {!heroImgFailed ? (
                      <div className="absolute inset-0">
                        <motion.div
                          className="absolute inset-0"
                          style={{ transform: heroArtTransform }}
                        >
                          <img
                            src={HERO_IMAGE_PATH}
                            width={1376}
                            height={768}
                            alt="Arquitetura de vidro que representa o roteamento entre múltiplos modelos de IA da LivreAI"
                            referrerPolicy="no-referrer"
                            loading="eager"
                            decoding="async"
                            fetchPriority="high"
                            onError={() => setHeroImgFailed(true)}
                            className="h-full w-full object-cover object-[52%_48%]"
                          />
                        </motion.div>
                      </div>
                    ) : (
                      <div className="flex h-full w-full items-center justify-center bg-[radial-gradient(80%_80%_at_50%_30%,rgba(94,146,146,0.18),transparent_65%),linear-gradient(180deg,#10181a,#07090a)] p-10">
                        <div className="text-center">
                          <Layers className="mx-auto h-10 w-10 text-acid" strokeWidth={1.4} />
                          <p className="mt-4 font-display text-3xl tracking-[-0.025em] text-paper">
                            Arquitetura multi-modelo
                          </p>
                          <p className="mx-auto mt-2 max-w-[28ch] text-sm leading-relaxed text-fog">
                            Um saldo, vários motores e fallback automático.
                          </p>
                        </div>
                      </div>
                    )}

                    <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-start justify-between p-5">
                      <span className="chip glass">
                        <span className="acid-dot" aria-hidden="true" />
                        {engineCount} {engineNoun} ativos
                      </span>
                      <span className="font-mono text-[0.58rem] uppercase tracking-[0.16em] text-paper/60">
                        PT-BR
                      </span>
                    </div>

                    <div className="absolute inset-x-4 bottom-4 z-10 sm:inset-x-5 sm:bottom-5">
                      <div className="glass rounded-[22px] p-5 sm:p-6">
                        <p className="font-mono text-[0.58rem] uppercase tracking-[0.16em] text-acid">
                          Roteamento em tempo real
                        </p>
                        <p className="mt-2 font-display text-[1.7rem] leading-none tracking-[-0.025em] text-paper sm:text-[2rem]">
                          Um saldo. {displayModels.length} {engineNoun}.
                        </p>
                        <p className="mt-3 text-xs leading-relaxed text-fog">
                          Fallback automático entre provedores, sem perder o fio da conversa.
                        </p>
                      </div>
                    </div>
                  </div>

                  <figcaption className="mt-4 flex items-center justify-between gap-4 px-1">
                    <span className="eyebrow">Arquitetura LivreAI</span>
                    <span className="font-mono text-[0.6rem] uppercase tracking-[0.12em] text-dim">
                      Multi-modelo · Estrutura em vidro
                    </span>
                  </figcaption>
                </figure>
              </div>
            </div>

            <div className="mt-16 overflow-hidden border-y border-white/10 lg:mt-20">
              <div className="grid grid-cols-2 lg:grid-cols-4">
                {stats.map((stat, index) => (
                  <Reveal
                    key={stat.label}
                    delay={index * 60}
                    className={`border-white/10 ${statCellBorder(index)}`}
                  >
                    <div className="flex h-full flex-col px-4 py-6 sm:px-6 sm:py-7">
                      <span className="eyebrow">{stat.label}</span>
                      <span className="display-md mt-3 text-paper">{stat.value}</span>
                      <p className="mt-3 max-w-[22ch] text-xs leading-relaxed text-fog">
                        {stat.description}
                      </p>
                    </div>
                  </Reveal>
                ))}
              </div>
            </div>
          </div>
        </section>

        <section id="diferenciais" className="border-t border-white/10 py-24 lg:py-32">
          <div className="container-page grid gap-14 lg:grid-cols-12 lg:gap-10">
            <Reveal className="lg:sticky lg:top-28 lg:col-span-4 lg:self-start">
              <p className="eyebrow">01 / Diferenciais</p>
              <h2 className="display-lg mt-5 max-w-[13ch] text-paper">
                Respostas diretas, <em className="text-acid">privacidade real</em> e preço em reais.
              </h2>
              <p className="body-copy mt-5 max-w-sm text-[0.94rem]">
                Sem cartão em dólar, sem configuração de servidor e sem prompts em inglês. Você
                pergunta; a LivreAI encontra o melhor caminho.
              </p>
            </Reveal>

            <div className="lg:col-span-8">
              {FEATURES.map((feature, index) => {
                const Icon = feature.icon;
                return (
                  <Reveal key={feature.title} delay={[0, 70, 120, 160][index] ?? 0}>
                    <article className="group border-t border-white/10 py-7 last:border-b sm:py-9">
                      <div className="grid gap-4 sm:grid-cols-[3.5rem_1fr_auto] sm:items-start">
                        <span className="font-mono text-[0.65rem] tracking-[0.14em] text-dim">
                          {feature.index}
                        </span>
                        <div>
                          <h3 className="text-[1.35rem] font-medium leading-[1.12] tracking-[-0.035em] text-paper sm:text-[1.55rem]">
                            {feature.title}
                          </h3>
                          <p className="mt-3 max-w-[62ch] text-sm leading-relaxed text-fog">
                            {feature.body}
                          </p>
                        </div>
                        <span className="hidden h-12 w-12 items-center justify-center rounded-full border border-white/10 bg-white/[0.02] text-paper transition-colors duration-300 group-hover:border-acid/40 group-hover:text-acid sm:flex">
                          <Icon className="h-[18px] w-[18px]" strokeWidth={1.5} />
                        </span>
                      </div>
                    </article>
                  </Reveal>
                );
              })}
            </div>
          </div>
        </section>

        <section id="motores" className="border-t border-white/10 py-24 lg:py-32">
          <div className="container-page">
            <Reveal className="flex flex-col gap-7 lg:flex-row lg:items-end lg:justify-between">
              <div className="max-w-2xl">
                <p className="eyebrow">02 / Motores</p>
                <h2 className="display-lg mt-5 text-paper">
                  O motor <em className="text-acid">certo</em> para cada conversa.
                </h2>
              </div>
              <p className="max-w-sm text-sm leading-relaxed text-fog lg:text-right">
                Todos os motores, um único saldo. Troque de motor no meio do projeto — e deixe o
                fallback cuidar das oscilações.
              </p>
            </Reveal>

            <div className="mt-12 grid grid-flow-row-dense grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
              {orderedModels.map((model, index) => {
                const visual = MODEL_VISUALS[model.id] ?? FALLBACK_MODEL_VISUAL;
                const Icon = visual.icon;
                const planLabel =
                  model.minPlan === 'FREE'
                    ? 'Incluído no Grátis'
                    : `A partir do ${PLAN_LABELS[model.minPlan]}`;

                return (
                  <Reveal
                    key={model.id}
                    delay={[0, 60, 90, 120, 150][index] ?? 150}
                    className={`h-full ${visual.span}`}
                  >
                    <article
                      onPointerMove={handleSpotlight}
                      className="spotlight lift surface group relative flex h-full min-h-[300px] flex-col overflow-hidden rounded-[28px] p-6 lg:p-7"
                    >
                      <div className="flex items-start justify-between gap-4">
                        <span className="flex h-11 w-11 items-center justify-center rounded-full border border-white/10 bg-white/[0.03] text-paper transition-colors duration-300 group-hover:border-acid/40 group-hover:text-acid">
                          <Icon className="h-[18px] w-[18px]" strokeWidth={1.5} />
                        </span>
                        <span className="pt-1 text-right font-mono text-[0.58rem] uppercase leading-relaxed tracking-[0.14em] text-dim">
                          {planLabel}
                        </span>
                      </div>

                      <div className="mt-8">
                        <h3 className="text-[1.5rem] font-medium leading-[1.05] tracking-[-0.04em] text-paper lg:text-[1.7rem]">
                          {cleanLabel(model.label)}
                        </h3>
                        <p className="mt-2 font-mono text-[0.64rem] uppercase tracking-[0.16em] text-fog">
                          {model.shortLabel}
                        </p>
                        <p className="mt-3 max-w-[38ch] text-sm leading-relaxed text-fog">
                          {model.description}
                        </p>
                      </div>

                      <div className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-2 pt-7 font-mono text-[0.6rem] uppercase tracking-[0.12em] text-dim">
                        <span className="inline-flex items-center gap-2">
                          <span className="acid-dot" aria-hidden="true" />
                          {model.latencyLabel}
                        </span>
                        <span>
                          {model.fallbackModelId ? 'Fallback automático' : 'Sem fallback'}
                        </span>
                      </div>
                    </article>
                  </Reveal>
                );
              })}
            </div>

            <div className="mt-8 flex flex-col items-start justify-between gap-3 sm:flex-row sm:items-center">
              <p className="eyebrow">Roteamento em tempo real · streaming em PT-BR</p>
              <button
                type="button"
                onClick={onStartChat}
                className="text-link"
              >
                Testar os motores
                <ArrowUpRight className="btn-arrow h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </section>

        <section id="planos" className="border-t border-white/10 py-24 lg:py-32">
          <div className="container-page grid gap-12 lg:grid-cols-12 lg:gap-10">
            <Reveal className="lg:sticky lg:top-28 lg:col-span-4 lg:self-start">
              <p className="eyebrow">03 / Planos</p>
              <h2 className="display-lg mt-5 max-w-[12ch] text-paper">
                Comece grátis. Fique pelo <em className="text-acid">volume</em>.
              </h2>
              <p className="body-copy mt-5 max-w-sm text-[0.94rem]">
                Sem fidelidade, sem renovação oculta no cartão e com liberação automática dos
                créditos. Escolha o ritmo, pague em reais e continue de onde parou.
              </p>
              <div className="mt-8 inline-flex items-center gap-3 rounded-full border border-white/10 bg-white/[0.02] px-4 py-2">
                <span className="acid-dot" aria-hidden="true" />
                <span className="font-mono text-[0.6rem] uppercase tracking-[0.14em] text-fog">
                  Liberação automática via Pix
                </span>
              </div>
            </Reveal>

            <div className="lg:col-span-8">
              <div className="grid gap-4 md:grid-cols-2">
                {plans.map((plan, index) => {
                  const isPopular = Boolean(plan.popular);
                  const cardText = isPopular ? 'text-ink-950' : 'text-paper';
                  const mutedText = isPopular ? 'text-ink-950/70' : 'text-fog';
                  const divider = isPopular ? 'border-ink-950/15' : 'border-white/10';
                  const isCurrentPlan = Boolean(user && user.plan === plan.id);
                  const isIncludedInCurrent = Boolean(
                    user &&
                      plan.id !== 'FREE' &&
                      !isCurrentPlan &&
                      hasPlanAccess(user.plan, plan.id),
                  );
                  const includedLabel = user
                    ? `Incluído no plano ${PLAN_LABELS[user.plan]}`
                    : '';
                  const badgeClass = isPopular
                    ? 'border-ink-950/15 text-ink-950/75'
                    : 'border-acid/40 text-acid';

                  return (
                    <Reveal key={plan.id} delay={[0, 70, 40, 110][index] ?? 0} className="h-full">
                      <article
                        className={`relative flex h-full flex-col rounded-[28px] p-6 sm:p-7 ${
                          isPopular ? 'plan-card-popular' : 'surface'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <h3
                              className={`text-[1.35rem] font-semibold leading-none tracking-[-0.04em] ${cardText}`}
                            >
                              {plan.name}
                            </h3>
                            <p className={`mt-2 text-xs leading-relaxed ${mutedText}`}>
                              {plan.audience}
                            </p>
                          </div>
                          {isCurrentPlan ? (
                            <span
                              className={`shrink-0 rounded-full border px-3 py-1.5 font-mono text-[0.56rem] uppercase tracking-[0.14em] ${badgeClass}`}
                            >
                              Seu plano atual
                            </span>
                          ) : (
                            isPopular && (
                              <span className="shrink-0 rounded-full border border-ink-950/15 px-3 py-1.5 font-mono text-[0.56rem] uppercase tracking-[0.14em] text-ink-950/75">
                                Mais escolhido
                              </span>
                            )
                          )}
                        </div>

                        <div className={`mt-8 border-b pb-6 ${divider}`}>
                          <div className="flex items-baseline gap-2">
                            <span
                              className={`text-[2.45rem] font-medium leading-none tracking-[-0.055em] tabular-nums ${cardText}`}
                            >
                              {plan.priceFormatted}
                            </span>
                            <span className={`text-xs ${mutedText}`}>{plan.billingCycle}</span>
                          </div>
                          <p
                            className={`mt-3 text-xs leading-relaxed ${
                              isPopular ? 'text-ink-950/75' : 'text-acid'
                            }`}
                          >
                            {plan.summary}
                          </p>
                        </div>

                        <ul className="mt-6 space-y-3">
                          {plan.features.map((feature) => (
                            <li
                              key={feature}
                              className={`flex items-start gap-2.5 text-sm leading-snug ${
                                isPopular ? 'text-ink-950/80' : 'text-[#c8cac3]'
                              }`}
                            >
                              <Check
                                className={`mt-0.5 h-4 w-4 shrink-0 ${
                                  isPopular ? 'text-ink-950' : 'text-acid'
                                }`}
                                strokeWidth={2}
                              />
                              <span>{feature}</span>
                            </li>
                          ))}
                        </ul>

                        <div className="mt-auto pt-8">
                          {isIncludedInCurrent ? (
                            <button type="button" disabled className="btn btn-outline w-full">
                              {includedLabel}
                              <Check className="h-4 w-4" />
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                if (plan.id === 'FREE') {
                                  onStartChat();
                                } else {
                                  onSelectPaidPlan(plan.id);
                                }
                              }}
                              className={`btn w-full ${
                                isPopular
                                  ? 'btn-ink'
                                  : plan.id === 'FREE'
                                    ? 'btn-secondary'
                                    : 'btn-outline'
                              }`}
                            >
                              {plan.id === 'FREE'
                                ? user && user.plan !== 'FREE'
                                  ? 'Abrir o chat'
                                  : 'Testar grátis agora'
                                : isCurrentPlan
                                  ? `Renovar ${plan.name} no Pix`
                                  : `Assinar ${plan.name} no Pix`}
                              <ArrowRight className="btn-arrow h-4 w-4" />
                            </button>
                          )}
                        </div>
                      </article>
                    </Reveal>
                  );
                })}
              </div>

              <p className="mt-5 max-w-[62ch] text-xs leading-relaxed text-dim">
                Pagamento por QR Code ou Pix Copia e Cola. Os créditos são liberados assim que o
                pagamento é confirmado. Sem renovação automática no cartão.
              </p>
            </div>
          </div>
        </section>

        <section className="cta-band">
          <div className="container-page relative z-10 py-20 lg:py-28">
            <Reveal className="flex flex-col gap-10 lg:flex-row lg:items-end lg:justify-between lg:gap-8">
              <div>
                <p className="font-mono text-[0.6rem] uppercase tracking-[0.18em] text-ink-950/65">
                  10 mensagens grátis · sem cartão
                </p>
                <h2 className="display-xl mt-4 text-[clamp(3.4rem,10vw,9.5rem)] leading-[0.83] text-ink-950">
                  Pergunte
                  <br />
                  <em>livre.</em>
                </h2>
              </div>
              <div className="flex max-w-xs flex-col items-start gap-4 lg:items-end lg:text-right">
                <button type="button" onClick={onStartChat} className="btn btn-ink btn-lg">
                  Começar agora
                  <ArrowUpRight className="btn-arrow h-4 w-4" />
                </button>
                <p className="text-sm leading-relaxed text-ink-950/70">
                  Sem cartão internacional. Sem configuração. Em português.
                </p>
              </div>
            </Reveal>
          </div>
        </section>
      </main>

      <footer inert={mobileMenuOpen} className="border-t border-white/10 bg-ink-950">
        <div className="container-page py-16 lg:py-20">
          <div className="grid gap-12 lg:grid-cols-12">
            <div className="lg:col-span-5">
              <a href="#topo" aria-label="LivreAI — ir para o topo" className="inline-block rounded-sm">
                <BrandMark size="lg" />
              </a>
              <p className="mt-5 max-w-sm text-sm leading-relaxed text-fog">
                Inteligência artificial sem censura, em português e com pagamento no Pix. Todos
                os motores, uma conta e o histórico no seu navegador.
              </p>
              <p className="mt-6 flex items-center gap-2 font-mono text-[0.6rem] uppercase tracking-[0.14em] text-dim">
                <span className="acid-dot" aria-hidden="true" />
                Pix · Português · Brasil
              </p>
            </div>

            <div className="lg:col-span-3">
              <p className="eyebrow">Explorar</p>
              <ul className="mt-5 space-y-3 text-sm">
                <li>
                  <a href="#diferenciais" className="text-fog transition-colors hover:text-paper">
                    Diferenciais
                  </a>
                </li>
                <li>
                  <a href="#motores" className="text-fog transition-colors hover:text-paper">
                    Motores
                  </a>
                </li>
                <li>
                  <a href="#planos" className="text-fog transition-colors hover:text-paper">
                    Planos
                  </a>
                </li>
              </ul>
            </div>

            <div className="lg:col-span-4">
              <p className="eyebrow">Sistema</p>
              <div className="mt-5 flex flex-col items-start gap-3 text-sm">
                {!user && (
                  <button
                    type="button"
                    onClick={() => onOpenAuth('login')}
                    className="text-left text-fog transition-colors hover:text-paper"
                  >
                    Entrar na conta
                  </button>
                )}
                <button
                  type="button"
                  onClick={onStartChat}
                  className="text-left text-fog transition-colors hover:text-paper"
                >
                  Abrir o workspace
                </button>
              </div>
            </div>
          </div>

          <div
            aria-hidden="true"
            className="mt-16 overflow-hidden border-t border-white/10 pt-8"
          >
            <p
              className="select-none font-display text-[clamp(5.2rem,18vw,17rem)] leading-[0.72] tracking-[-0.045em] text-[rgba(242,238,228,0.035)]"
              style={{ WebkitTextStroke: '1px rgba(242, 238, 228, 0.16)' }}
            >
              LivreAI
            </p>
          </div>

          <div className="mt-6 flex flex-col gap-3 border-t border-white/10 pt-6 text-[0.68rem] text-dim sm:flex-row sm:items-center sm:justify-between">
            <span>
              © {new Date().getFullYear()} LivreAI. Inteligência artificial sem censura para o
              Brasil.
            </span>
            <span className="font-mono uppercase tracking-[0.14em]">Feito em português</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
