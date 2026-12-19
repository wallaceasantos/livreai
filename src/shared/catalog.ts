export type Role = 'USER' | 'ADMIN';
export type PlanTier = 'FREE' | 'STARTER' | 'PRO' | 'VIP';
export type UserStatus = 'ACTIVE' | 'BANNED';
export type PixStatus = 'PENDING' | 'APPROVED' | 'EXPIRED' | 'FAILED';

export interface PlanDefinition {
  id: PlanTier;
  name: string;
  audience: string;
  priceCents: number;
  priceFormatted: string;
  billingCycle: string;
  monthlyMessages: number;
  ergoMonthlyLimit: number;
  popular?: boolean;
  summary: string;
  features: string[];
}

export interface ModelDefinition {
  id: string;
  label: string;
  shortLabel: string;
  description: string;
  minPlan: PlanTier;
  enabled: boolean;
  fallbackModelId: string | null;
  costPer1kInputUsd: number;
  costPer1kOutputUsd: number;
  monthlyCapForVip?: number;
  latencyLabel: string;
}

export interface PromptTemplate {
  id: string;
  title: string;
  category: string;
  description: string;
  suggestedModelId: string;
  prompt: string;
}

export interface UserProfile {
  id: string;
  email: string;
  name: string;
  role: Role;
  status: UserStatus;
  plan: PlanTier;
  messageCredits: number;
  monthlyLimit: number;
  ergoUsedThisMonth: number;
  emailVerified: boolean;
  createdAt: string;
}

export interface GlobalSettingsPublic {
  hasApiKey: boolean;
  apiKeyPreview: string | null;
  envFallbackActive: boolean;
  contextWindowSize: number;
  systemPrompt: string;
  usdToBrlRate: number;
}

export interface AdminOverviewStats {
  monthlyRevenueBrl: number;
  activeSubscribers: number;
  totalUsers: number;
  messagesToday: number;
  messagesThisMonth: number;
  estimatedApiCostUsd: number;
  estimatedApiCostBrl: number;
  netProfitBrl: number;
  netProfitMarginPct: number;
  usdToBrlRate: number;
  planBreakdown: Record<PlanTier, number>;
  recentPixTransactions: Array<{
    id: string;
    userEmail: string;
    plan: PlanTier;
    amountCents: number;
    status: PixStatus;
    createdAt: string;
    paidAt: string | null;
  }>;
}

export interface PixCheckoutResponse {
  transactionId: string;
  plan: PlanTier;
  planName: string;
  amountCents: number;
  creditsGranted: number;
  status: PixStatus;
  qrCodePayload: string;
  qrCodeDataUrl: string;
  expiresAt: string;
}

export const PLAN_RANK: Record<PlanTier, number> = {
  FREE: 0,
  STARTER: 1,
  PRO: 2,
  VIP: 3,
};

export function hasPlanAccess(userPlan: PlanTier, minPlan: PlanTier): boolean {
  return PLAN_RANK[userPlan] >= PLAN_RANK[minPlan];
}

export const PLANS: PlanDefinition[] = [
  {
    id: 'FREE',
    name: 'Grátis',
    audience: 'Para testar sem cadastro de cartão',
    priceCents: 0,
    priceFormatted: 'R$ 0,00',
    billingCycle: 'teste inicial',
    monthlyMessages: 10,
    ergoMonthlyLimit: 0,
    summary: '10 mensagens totais no Modo Rápido',
    features: [
      '10 mensagens gratuitas para testar agora',
      'Acesso ao Modo Rápido & Livre (Qwen4 35B)',
      'Modo Fantasma com limpeza instantânea',
      'Histórico 100% salvo no seu navegador',
    ],
  },
  {
    id: 'STARTER',
    name: 'Starter',
    audience: 'Para uso diário direto ao ponto',
    priceCents: 2990,
    priceFormatted: 'R$ 29,90',
    billingCycle: '/mês no Pix',
    monthlyMessages: 1000,
    ergoMonthlyLimit: 0,
    summary: '1.000 mensagens/mês · Rápido + Ágil',
    features: [
      '1.000 mensagens renovadas todo mês',
      'Rápido & Livre (Qwen4 35B)',
      'Ágil & Direto (Inkling 2 Mini)',
      'Fallback automático sem interrupções',
    ],
  },
  {
    id: 'PRO',
    name: 'Pro',
    audience: 'Mais escolhido por criadores e profissionais',
    priceCents: 5990,
    priceFormatted: 'R$ 59,90',
    billingCycle: '/mês no Pix',
    monthlyMessages: 3000,
    ergoMonthlyLimit: 0,
    popular: true,
    summary: '3.000 mensagens/mês · Raciocínio + Criativo',
    features: [
      '3.000 mensagens por mês',
      'Todos os modelos do plano Starter',
      'Raciocínio & Contexto (DeepSeek V4.1 Flash)',
      'Escrita & Roleplay (Dolphin Venice)',
    ],
  },
  {
    id: 'VIP',
    name: 'VIP',
    audience: 'Para máxima profundidade e volume pesado',
    priceCents: 11990,
    priceFormatted: 'R$ 119,90',
    billingCycle: '/mês no Pix',
    monthlyMessages: 5000,
    ergoMonthlyLimit: 300,
    summary: '5.000 mensagens/mês · Inclui Ergo 1.0',
    features: [
      '5.000 mensagens por mês',
      'Todos os modelos do plano Pro',
      'Potência Máxima (Ergo 1.0 — até 300 msgs/mês)',
      'Prioridade de roteamento e suporte direto',
    ],
  },
];

export const DEFAULT_MODELS: ModelDefinition[] = [
  {
    id: 'aimlapi/qwen4-35b-a3b-uncensored',
    label: '⚡ Rápido & Livre',
    shortLabel: 'Qwen4 35B',
    description: 'Respostas rápidas, diretas e sem rodeios para o dia a dia.',
    minPlan: 'FREE',
    enabled: true,
    fallbackModelId: 'aimlapi/inkling-2-mini-uncensored',
    costPer1kInputUsd: 0.00045,
    costPer1kOutputUsd: 0.0012,
    latencyLabel: '~0,8s',
  },
  {
    id: 'aimlapi/inkling-2-mini-uncensored',
    label: '🚀 Ágil & Direto',
    shortLabel: 'Inkling 2 Mini',
    description: 'Ultra veloz para brainstorming, traduções, copy curta e código.',
    minPlan: 'STARTER',
    enabled: true,
    fallbackModelId: 'aimlapi/qwen4-35b-a3b-uncensored',
    costPer1kInputUsd: 0.00035,
    costPer1kOutputUsd: 0.0009,
    latencyLabel: '~0,5s',
  },
  {
    id: 'aimlapi/deepseek-v4.1-flash-uncensored',
    label: '🧠 Raciocínio & Contexto',
    shortLabel: 'DeepSeek V4.1 Flash',
    description: 'Análise profunda, arquitetura técnica, estratégia e lógica complexa.',
    minPlan: 'PRO',
    enabled: true,
    fallbackModelId: 'aimlapi/qwen4-35b-a3b-uncensored',
    costPer1kInputUsd: 0.0008,
    costPer1kOutputUsd: 0.0024,
    latencyLabel: '~1,4s',
  },
  {
    id: 'cognitivecomputations/dolphin-venice',
    label: '🎭 Escrita & Roleplay',
    shortLabel: 'Dolphin Venice',
    description: 'Narrativa criativa, ficção adulta, roteiros e diálogos sem sermões.',
    minPlan: 'PRO',
    enabled: true,
    fallbackModelId: 'aimlapi/deepseek-v4.1-flash-uncensored',
    costPer1kInputUsd: 0.0009,
    costPer1kOutputUsd: 0.0026,
    latencyLabel: '~1,2s',
  },
  {
    id: 'aimlapi/ergo-1.0-uncensored',
    label: '👑 Potência Máxima',
    shortLabel: 'Ergo 1.0',
    description: 'Nosso modelo de fronteira para problemas complexos e escrita magistral (limite de 300 msgs/mês no VIP).',
    minPlan: 'VIP',
    enabled: true,
    fallbackModelId: 'aimlapi/deepseek-v4.1-flash-uncensored',
    costPer1kInputUsd: 0.0035,
    costPer1kOutputUsd: 0.0095,
    monthlyCapForVip: 300,
    latencyLabel: '~2,1s',
  },
];

export const PROMPT_TEMPLATES: PromptTemplate[] = [
  {
    id: 'fiction-thriller',
    title: '✍️ Escritor de Ficção & Suspense',
    category: 'Narrativa',
    description: 'Cenas intensas, diálogos realistas e tramas policiais sem suavização artificial.',
    suggestedModelId: 'cognitivecomputations/dolphin-venice',
    prompt:
      'Atue como um romancista de suspense noir brasileiro. Escreva a cena de abertura de um thriller ambientado em São Paulo à noite, onde um perito descobre uma pista comprometedora em um dossiê confidencial. Use ritmo tenso, descrições sensoriais precisas e diálogos secos.',
  },
  {
    id: 'unfiltered-copywriter',
    title: '📈 Copywriter Sem Filtros',
    category: 'Conversão',
    description: 'Headlines afiadas, cartas de vendas diretas e ângulos persuasivos sem clichês.',
    suggestedModelId: 'aimlapi/qwen4-35b-a3b-uncensored',
    prompt:
      'Atue como um copywriter sênior de resposta direta no Brasil. Crie 5 headlines de alto impacto e uma estrutura de página de vendas (problema, agitação, mecanismo único e oferta no Pix) para um curso prático de automação comercial voltado para pequenos empresários.',
  },
  {
    id: 'cybersecurity-analyst',
    title: '🛡️ Analista de Cibersegurança',
    category: 'Segurança Defensiva',
    description: 'Revisão técnica de vulnerabilidades, hardening de APIs e cenários de pentest autorizado.',
    suggestedModelId: 'aimlapi/deepseek-v4.1-flash-uncensored',
    prompt:
      'Atue como um engenheiro de AppSec realizando uma auditoria defensiva em uma API REST Node.js + PostgreSQL. Liste os 5 vetores de ataque mais críticos em sistemas de créditos/pagamentos (incluindo race conditions e falsificação de webhook) e forneça exemplos concretos de mitigação em TypeScript.',
  },
  {
    id: 'video-scriptwriter',
    title: '🎬 Roteirista de Vídeos',
    category: 'YouTube & Reels',
    description: 'Ganchos de retenção nos primeiros 3 segundos, ritmo dinâmico e CTA natural.',
    suggestedModelId: 'aimlapi/inkling-2-mini-uncensored',
    prompt:
      'Escreva um roteiro de 60 segundos para Reels/TikTok sobre por que a maioria das pessoas desperdiça dinheiro pagando assinaturas de IA em dólar quando existem alternativas mais rápidas. Inclua gancho visual nos primeiros 3 segundos, quebras de padrão e chamada final clara.',
  },
];

export const DEFAULT_SYSTEM_PROMPT = `Você é o assistente da plataforma LivreAI, uma inteligência artificial avançada, direta, útil e sem moralismos desnecessários.
Regras fundamentais:
1. Responda SEMPRE em Português do Brasil (PT-BR) natural, fluido e claro, a menos que o usuário peça outro idioma.
2. Seja objetivo, honesto e evite sermões, avisos paternalistas ou introduções genéricas.
3. Estruture respostas longas com Markdown limpo (títulos, listas e blocos de código bem formatados quando aplicável).`;

export function formatBrlFromCents(cents: number): string {
  return (cents / 100).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
}

export function formatBrl(value: number): string {
  return value.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
}

export function formatUsd(value: number): string {
  return value.toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}
