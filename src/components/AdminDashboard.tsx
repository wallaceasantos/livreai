import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  Ban,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CircleDollarSign,
  Cpu,
  KeyRound,
  LayoutDashboard,
  LogOut,
  MessageSquare,
  MessagesSquare,
  Plus,
  RefreshCw,
  Save,
  Search,
  Sliders,
  TrendingUp,
  Users,
  UsersRound,
  Wallet,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import {
  formatBrl,
  formatBrlFromCents,
  formatUsd,
  type AdminOverviewStats,
  type GlobalSettingsPublic,
  type ModelDefinition,
  type PixStatus,
  type PlanTier,
  type UserProfile,
} from '../shared/catalog';
import {
  ApiError,
  fetchAdminModels,
  fetchAdminOverview,
  fetchAdminSettings,
  fetchAdminUsers,
  patchAdminModel,
  patchAdminSettings,
  patchAdminUser,
} from '../lib/api';
import { cleanLabel, initials } from '../lib/display';
import { BrandMark } from './ui/BrandMark';

type AdminTab = 'overview' | 'models' | 'users' | 'settings';

const TAB_ORDER: AdminTab[] = ['overview', 'models', 'users', 'settings'];

const TAB_META: Record<
  AdminTab,
  { label: string; kicker: string; description: string; icon: LucideIcon }
> = {
  overview: {
    label: 'Visão geral',
    kicker: 'Operação',
    description: 'Caixa, assinantes e consumo em tempo real.',
    icon: LayoutDashboard,
  },
  models: {
    label: 'Modelos & fallback',
    kicker: 'Catálogo',
    description: 'Roteamento, planos mínimos e fallback automático por motor.',
    icon: Cpu,
  },
  users: {
    label: 'Usuários',
    kicker: 'Base de contas',
    description: 'Créditos, planos e suspensões com atualização imediata.',
    icon: Users,
  },
  settings: {
    label: 'Configurações globais',
    kicker: 'Infraestrutura',
    description: 'Credenciais, janela de contexto, câmbio e instrução padrão.',
    icon: Sliders,
  },
};

const PLAN_OPTIONS: Array<{ value: PlanTier; label: string; color: string }> = [
  { value: 'FREE', label: 'Grátis', color: '#49555a' },
  { value: 'STARTER', label: 'Starter', color: '#8a9a94' },
  { value: 'PRO', label: 'Pro', color: '#c9f56f' },
  { value: 'VIP', label: 'VIP', color: '#f2eee4' },
];

const PLAN_LABELS: Record<PlanTier, string> = {
  FREE: 'Grátis',
  STARTER: 'Starter',
  PRO: 'Pro',
  VIP: 'VIP',
};

interface AdminDashboardProps {
  user: UserProfile;
  onNavigateChat: () => void;
  onLogout: () => void;
  onModelsChanged: (models: ModelDefinition[]) => void;
}

interface KpiCardProps {
  label: string;
  value: string;
  note: React.ReactNode;
  icon: LucideIcon;
  accent?: boolean;
}

function KpiCard({ label, value, note, icon: Icon, accent = false }: KpiCardProps) {
  return (
    <div className="surface rounded-2xl p-5">
      <div className="flex items-start justify-between gap-3">
        <p className="min-h-[1.75rem] font-mono text-[0.58rem] uppercase tracking-[0.14em] text-fog">
          {label}
        </p>
        <Icon className="h-4 w-4 shrink-0 text-dim" strokeWidth={1.6} />
      </div>
      <p
        className={`mt-4 whitespace-nowrap tabular-nums text-[1.7rem] font-medium leading-none tracking-[-0.045em] ${
          accent ? 'text-acid' : 'text-paper'
        }`}
      >
        {value}
      </p>
      <div className="mt-3 text-[0.68rem] leading-relaxed text-fog">{note}</div>
    </div>
  );
}

function transactionStatus(status: PixStatus): { label: string; className: string } {
  if (status === 'APPROVED') {
    return { label: 'Aprovado', className: 'text-acid' };
  }
  if (status === 'PENDING') {
    return { label: 'Pendente', className: 'text-amber-300' };
  }
  return { label: 'Expirado', className: 'text-red-300' };
}

export function AdminDashboard({
  user,
  onNavigateChat,
  onLogout,
  onModelsChanged,
}: AdminDashboardProps) {
  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [overview, setOverview] = useState<AdminOverviewStats | null>(null);
  const [models, setModels] = useState<ModelDefinition[]>([]);
  const [settings, setSettings] = useState<GlobalSettingsPublic | null>(null);

  const [usersData, setUsersData] = useState<{
    users: UserProfile[];
    total: number;
    page: number;
    totalPages: number;
  }>({ users: [], total: 0, page: 1, totalPages: 1 });
  const [searchQuery, setSearchQuery] = useState('');
  const [usersPage, setUsersPage] = useState(1);
  const [usersLoading, setUsersLoading] = useState(true);

  const [apiKeyInput, setApiKeyInput] = useState('');
  const [contextWindow, setContextWindow] = useState(12);
  const [systemPrompt, setSystemPrompt] = useState('');
  const [usdRate, setUsdRate] = useState(5.8);

  const [loading, setLoading] = useState(true);
  const [savingSettings, setSavingSettings] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const activeMeta = TAB_META[activeTab];

  const showToast = useCallback((type: 'ok' | 'err', text: string) => {
    setFeedback({ type, text });
    window.setTimeout(() => {
      setFeedback((previous) => (previous?.text === text ? null : previous));
    }, 3200);
  }, []);

  const loadAllBase = useCallback(async () => {
    setLoading(true);
    try {
      const [overviewResponse, modelsResponse, settingsResponse] = await Promise.all([
        fetchAdminOverview(),
        fetchAdminModels(),
        fetchAdminSettings(),
      ]);
      setOverview(overviewResponse);
      setModels(modelsResponse.models);
      setSettings(settingsResponse);
      setContextWindow(settingsResponse.contextWindowSize);
      setSystemPrompt(settingsResponse.systemPrompt);
      setUsdRate(settingsResponse.usdToBrlRate);
    } catch (err) {
      showToast(
        'err',
        err instanceof ApiError ? err.message : 'Erro ao carregar dados administrativos.',
      );
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  const loadUsers = useCallback(async () => {
    setUsersLoading(true);
    try {
      const response = await fetchAdminUsers({
        search: searchQuery,
        page: usersPage,
        pageSize: 6,
      });
      setUsersData({
        users: response.users,
        total: response.total,
        page: response.page,
        totalPages: response.totalPages,
      });
    } catch (err) {
      showToast(
        'err',
        err instanceof ApiError ? err.message : 'Erro ao carregar lista de usuários.',
      );
    } finally {
      setUsersLoading(false);
    }
  }, [searchQuery, usersPage, showToast]);

  useEffect(() => {
    loadAllBase();
  }, [loadAllBase]);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  async function handleModelUpdate(
    modelId: string,
    patch: { enabled?: boolean; minPlan?: PlanTier; fallbackModelId?: string | null },
  ) {
    try {
      const response = await patchAdminModel(modelId, patch);
      const nextModels = models.map((model) =>
        model.id === modelId ? response.model : model,
      );
      setModels(nextModels);
      onModelsChanged(nextModels);
      showToast('ok', `Configuração de ${response.model.shortLabel} atualizada.`);
    } catch (err) {
      showToast('err', err instanceof ApiError ? err.message : 'Falha ao atualizar modelo.');
    }
  }

  async function handleUserUpdate(
    targetUserId: string,
    patch: { addCredits?: number; plan?: PlanTier; status?: 'ACTIVE' | 'BANNED' },
    successMessage: string,
  ) {
    try {
      await patchAdminUser(targetUserId, patch);
      await Promise.all([loadUsers(), fetchAdminOverview().then(setOverview)]);
      showToast('ok', successMessage);
    } catch (err) {
      showToast('err', err instanceof ApiError ? err.message : 'Falha ao atualizar usuário.');
    }
  }

  async function handleSaveSettings(event: React.FormEvent) {
    event.preventDefault();
    setSavingSettings(true);
    try {
      const payload: {
        aimlApiKey?: string;
        contextWindowSize: number;
        systemPrompt: string;
        usdToBrlRate: number;
      } = {
        contextWindowSize: contextWindow,
        systemPrompt,
        usdToBrlRate: usdRate,
      };
      if (apiKeyInput.trim().length > 0) {
        payload.aimlApiKey = apiKeyInput.trim();
      }
      const updated = await patchAdminSettings(payload);
      setSettings(updated);
      setApiKeyInput('');
      const nextOverview = await fetchAdminOverview();
      setOverview(nextOverview);
      showToast('ok', 'Configurações globais salvas com sucesso.');
    } catch (err) {
      showToast(
        'err',
        err instanceof ApiError ? err.message : 'Falha ao salvar configurações.',
      );
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleClearApiKeyOverride() {
    setSavingSettings(true);
    try {
      const updated = await patchAdminSettings({ aimlApiKey: null });
      setSettings(updated);
      showToast('ok', 'Chave manual removida; usando a variável de ambiente AIMLAPI_KEY.');
    } catch (err) {
      showToast('err', err instanceof ApiError ? err.message : 'Erro ao limpar chave.');
    } finally {
      setSavingSettings(false);
    }
  }

  function renderTabButton(tab: AdminTab, vertical: boolean) {
    const meta = TAB_META[tab];
    const Icon = meta.icon;
    const isActive = activeTab === tab;
    return (
      <button
        key={tab}
        type="button"
        onClick={() => setActiveTab(tab)}
        aria-current={isActive ? 'page' : undefined}
        className={`flex items-center gap-3 rounded-xl text-left transition-colors ${
          vertical ? 'w-full px-3 py-2.5 text-sm' : 'shrink-0 px-3 py-2 text-xs'
        } ${
          isActive
            ? 'bg-white/[0.06] text-paper'
            : 'text-fog hover:bg-white/[0.03] hover:text-paper'
        }`}
      >
        <Icon
          className={`h-4 w-4 shrink-0 ${isActive ? 'text-acid' : 'text-dim'}`}
          strokeWidth={1.6}
        />
        <span>{meta.label}</span>
        {vertical && isActive && (
          <span className="acid-dot ml-auto" aria-hidden="true" />
        )}
      </button>
    );
  }

  return (
    <div className="flex min-h-dvh bg-ink-950 text-paper">
      <aside className="sticky top-0 hidden h-dvh w-[264px] shrink-0 flex-col border-r border-white/10 bg-ink-900/55 lg:flex">
        <div className="border-b border-white/10 px-5 py-5">
          <div className="inline-flex">
            <BrandMark size="sm" />
          </div>
          <p className="eyebrow mt-3">Console administrativo</p>
        </div>

        <nav aria-label="Navegação administrativa" className="flex-1 p-3">
          <p className="eyebrow px-3 pb-2 pt-2">Operação</p>
          <div className="flex flex-col gap-1">
            {TAB_ORDER.map((tab) => renderTabButton(tab, true))}
          </div>
        </nav>

        <div className="border-t border-white/10 p-4">
          <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-3">
            <p className="eyebrow">Sessão</p>
            <p className="mt-2 truncate text-xs font-medium text-paper">{user.name}</p>
            <p className="truncate text-[0.65rem] text-dim">{user.email}</p>
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="btn btn-secondary btn-sm mt-3 w-full"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sair da conta
          </button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 border-b border-white/10 bg-ink-950/80 backdrop-blur-xl">
          <div className="flex h-[68px] items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
            <div className="flex min-w-0 items-center gap-3">
              <div className="inline-flex lg:hidden">
                <BrandMark size="sm" />
              </div>
              <div className="hidden min-w-0 items-center gap-2 text-xs text-fog lg:flex">
                <span className="font-mono text-[0.58rem] uppercase tracking-[0.14em] text-dim">
                  Console LivreAI
                </span>
                <span aria-hidden="true" className="text-dim">
                  /
                </span>
                <span className="truncate text-paper">{activeMeta.label}</span>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={onNavigateChat}
                className="btn btn-primary btn-sm"
              >
                <MessageSquare className="h-3.5 w-3.5" />
                Abrir chat
              </button>
              <button
                type="button"
                onClick={onLogout}
                title="Sair da conta"
                aria-label="Sair da conta"
                className="btn btn-secondary btn-sm"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Sair</span>
              </button>
            </div>
          </div>

          <div className="border-t border-white/10 px-4 py-2 sm:px-6 lg:hidden">
            <nav
              aria-label="Seções do painel"
              className="flex gap-1 overflow-x-auto pb-0.5"
            >
              {TAB_ORDER.map((tab) => renderTabButton(tab, false))}
            </nav>
          </div>
        </header>

        <main className="flex-1 px-4 py-7 sm:px-6 lg:px-8 lg:py-9">
          <div className="mx-auto max-w-[1240px]">
            <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <p className="eyebrow">{activeMeta.kicker}</p>
                <h1 className="mt-3 font-display text-[clamp(2.4rem,4vw,3.5rem)] leading-[0.88] tracking-[-0.03em] text-paper">
                  {activeMeta.label}
                </h1>
                <p className="mt-3 max-w-xl text-sm leading-relaxed text-fog">
                  {activeMeta.description}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  loadAllBase();
                  loadUsers();
                }}
                disabled={loading}
                className="btn btn-secondary btn-sm self-start disabled:opacity-60 sm:self-auto"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${
                    loading ? 'animate-spin motion-reduce:animate-none' : ''
                  }`}
                />
                <span>Atualizar dados</span>
              </button>
            </div>

            {feedback && (
              <div
                role={feedback.type === 'err' ? 'alert' : 'status'}
                className={`message-in mt-6 flex items-start gap-2.5 rounded-2xl border px-4 py-3 text-xs leading-relaxed ${
                  feedback.type === 'ok'
                    ? 'border-acid/20 bg-acid/[0.05] text-paper'
                    : 'border-red-500/20 bg-red-500/[0.07] text-red-200'
                }`}
              >
                {feedback.type === 'ok' ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-acid" />
                ) : (
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                )}
                <span>{feedback.text}</span>
              </div>
            )}

            {activeTab === 'overview' && (
              <div className="mt-8 space-y-4">
                {loading && !overview ? (
                  <>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
                      {Array.from({ length: 5 }).map((_, index) => (
                        <div key={index} className="skeleton h-[126px] rounded-2xl" />
                      ))}
                    </div>
                    <div className="grid gap-4 lg:grid-cols-12">
                      <div className="skeleton h-[320px] rounded-[24px] lg:col-span-4" />
                      <div className="skeleton h-[320px] rounded-[24px] lg:col-span-8" />
                    </div>
                  </>
                ) : overview ? (
                  <>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
                      <KpiCard
                        label="Faturamento mensal"
                        value={formatBrl(overview.monthlyRevenueBrl)}
                        note="MRR recorrente via Pix"
                        icon={Wallet}
                      />
                      <KpiCard
                        label="Assinantes ativos"
                        value={overview.activeSubscribers.toLocaleString('pt-BR')}
                        note={`de ${overview.totalUsers} contas totais`}
                        icon={UsersRound}
                      />
                      <KpiCard
                        label="Mensagens hoje"
                        value={overview.messagesToday.toLocaleString('pt-BR')}
                        note={`${overview.messagesThisMonth.toLocaleString('pt-BR')} nos últimos 30 dias`}
                        icon={MessagesSquare}
                      />
                      <KpiCard
                        label="Custo estimado de API"
                        value={formatUsd(overview.estimatedApiCostUsd)}
                        note={
                          <>
                            ≈ {formatBrl(overview.estimatedApiCostBrl)} · US$ 1 = R${' '}
                            {overview.usdToBrlRate.toFixed(2)}
                          </>
                        }
                        icon={CircleDollarSign}
                      />
                      <KpiCard
                        label="Margem líquida"
                        value={`${overview.netProfitMarginPct}%`}
                        note={`Lucro: ${formatBrl(overview.netProfitBrl)}`}
                        icon={TrendingUp}
                        accent
                      />
                    </div>

                    <div className="grid gap-4 lg:grid-cols-12">
                      <section className="surface flex flex-col rounded-[24px] p-5 sm:p-6 lg:col-span-4">
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <h2 className="text-base font-medium tracking-[-0.02em] text-paper">
                              Distribuição por plano
                            </h2>
                            <p className="mt-1 text-xs leading-relaxed text-fog">
                              Base atual segmentada por nível de assinatura
                            </p>
                          </div>
                          <span className="chip">
                            {overview.totalUsers.toLocaleString('pt-BR')} contas
                          </span>
                        </div>

                        <div
                          className="mt-6 flex h-2 overflow-hidden rounded-full bg-white/[0.05]"
                          aria-hidden="true"
                        >
                          {overview.totalUsers > 0 &&
                            PLAN_OPTIONS.map((plan) => {
                              const count = overview.planBreakdown[plan.value] ?? 0;
                              return (
                                <span
                                  key={plan.value}
                                  style={{
                                    width: `${(count / overview.totalUsers) * 100}%`,
                                    background: plan.color,
                                  }}
                                />
                              );
                            })}
                        </div>

                        <ul className="mt-5 space-y-3">
                          {PLAN_OPTIONS.map((plan) => {
                            const count = overview.planBreakdown[plan.value] ?? 0;
                            const percentage =
                              overview.totalUsers > 0
                                ? Math.round((count / overview.totalUsers) * 100)
                                : 0;
                            return (
                              <li
                                key={plan.value}
                                className="flex items-center justify-between gap-3 text-xs"
                              >
                                <span className="flex items-center gap-2 text-paper">
                                  <span
                                    className="h-1.5 w-1.5 rounded-full"
                                    style={{ background: plan.color }}
                                  />
                                  {plan.label}
                                </span>
                                <span className="font-mono text-[0.62rem] tabular-nums text-fog">
                                  {count} · {percentage}%
                                </span>
                              </li>
                            );
                          })}
                        </ul>

                        <div className="mt-auto pt-6">
                          <button
                            type="button"
                            onClick={() => setActiveTab('users')}
                            className="text-link"
                          >
                            Ver todos os usuários
                            <ArrowUpRight className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </section>

                      <section className="surface overflow-hidden rounded-[24px] lg:col-span-8">
                        <div className="flex items-start justify-between gap-3 border-b border-white/10 px-5 py-4 sm:px-6">
                          <div>
                            <h2 className="text-base font-medium tracking-[-0.02em] text-paper">
                              Últimas transações Pix
                            </h2>
                            <p className="mt-1 text-xs leading-relaxed text-fog">
                              Recebimentos processados automaticamente pelo webhook.
                            </p>
                          </div>
                          <span className="hidden font-mono text-[0.56rem] uppercase tracking-[0.12em] text-dim sm:inline">
                            /api/webhooks/pix
                          </span>
                        </div>

                        <div className="overflow-x-auto">
                          <table className="w-full min-w-[640px] border-collapse text-left text-sm">
                            <thead>
                              <tr className="border-b border-white/10">
                                {['Cliente', 'Plano', 'Valor', 'Status'].map((label, index) => (
                                  <th
                                    key={label}
                                    className={`px-5 py-3.5 font-mono text-[0.56rem] font-medium uppercase tracking-[0.14em] text-dim sm:px-6 ${
                                      index >= 2 ? 'text-right' : ''
                                    }`}
                                  >
                                    {label}
                                  </th>
                                ))}
                              </tr>
                            </thead>
                            <tbody>
                              {overview.recentPixTransactions.length === 0 ? (
                                <tr>
                                  <td
                                    colSpan={4}
                                    className="px-6 py-12 text-center text-xs text-fog"
                                  >
                                    Nenhuma transação registrada até agora.
                                  </td>
                                </tr>
                              ) : (
                                overview.recentPixTransactions.map((transaction) => {
                                  const status = transactionStatus(transaction.status);
                                  return (
                                    <tr
                                      key={transaction.id}
                                      className="border-b border-white/[0.06] last:border-0 hover:bg-white/[0.02]"
                                    >
                                      <td className="max-w-[240px] truncate px-5 py-3.5 text-xs text-paper sm:px-6">
                                        <span title={transaction.userEmail}>
                                          {transaction.userEmail}
                                        </span>
                                      </td>
                                      <td className="px-5 py-3.5 text-xs text-fog sm:px-6">
                                        {PLAN_LABELS[transaction.plan]}
                                      </td>
                                      <td className="px-5 py-3.5 text-right font-mono text-xs tabular-nums text-paper sm:px-6">
                                        {formatBrlFromCents(transaction.amountCents)}
                                      </td>
                                      <td className="px-5 py-3.5 text-right text-xs font-medium sm:px-6">
                                        <span className={status.className}>
                                          {status.label}
                                        </span>
                                      </td>
                                    </tr>
                                  );
                                })
                              )}
                            </tbody>
                          </table>
                        </div>
                      </section>
                    </div>
                  </>
                ) : (
                  <div className="surface flex flex-col items-center rounded-[24px] px-6 py-14 text-center">
                    <AlertCircle className="h-6 w-6 text-fog" />
                    <p className="mt-4 text-sm text-paper">
                      Não foi possível carregar a visão geral.
                    </p>
                    <p className="mt-1 max-w-[40ch] text-xs leading-relaxed text-fog">
                      Use “Atualizar dados” para tentar novamente.
                    </p>
                  </div>
                )}
              </div>
            )}

            {activeTab === 'models' && (
              <section className="surface mt-8 overflow-hidden rounded-[24px]">
                <div className="flex flex-col gap-3 border-b border-white/10 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
                  <div>
                    <h2 className="text-base font-medium tracking-[-0.02em] text-paper">
                      Catálogo de motores
                    </h2>
                    <p className="mt-1 max-w-xl text-xs leading-relaxed text-fog">
                      Ative ou desative em tempo real, ajuste o plano mínimo e defina o
                      fallback automático.
                    </p>
                  </div>
                  <span className="chip shrink-0">{models.length} modelos</span>
                </div>

                {loading && models.length === 0 ? (
                  <div className="space-y-3 p-5 sm:p-6">
                    {Array.from({ length: 4 }).map((_, index) => (
                      <div key={index} className="skeleton h-16 rounded-xl" />
                    ))}
                  </div>
                ) : models.length === 0 ? (
                  <div className="px-6 py-14 text-center text-sm text-fog">
                    Nenhum modelo cadastrado no momento.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[980px] border-collapse text-left text-sm">
                      <thead>
                        <tr className="border-b border-white/10">
                          {[
                            'Modo & ID técnico',
                            'Status',
                            'Plano mínimo',
                            'Fallback automático',
                            'Custo 1k out',
                          ].map((label, index) => (
                            <th
                              key={label}
                              className={`px-5 py-3.5 font-mono text-[0.56rem] font-medium uppercase tracking-[0.14em] text-dim sm:px-6 ${
                                index === 4 ? 'text-right' : ''
                              }`}
                            >
                              {label}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {models.map((model, index) => (
                          <tr
                            key={model.id}
                            className="border-b border-white/[0.06] last:border-0 hover:bg-white/[0.02]"
                          >
                            <td className="px-5 py-4 sm:px-6">
                              <div className="flex items-start gap-3">
                                <span className="mt-0.5 font-mono text-[0.6rem] tabular-nums text-dim">
                                  {String(index + 1).padStart(2, '0')}
                                </span>
                                <div className="min-w-0">
                                  <div className="font-medium text-paper">
                                    {cleanLabel(model.label)}
                                  </div>
                                  <div className="mt-0.5 break-all font-mono text-[0.62rem] text-dim">
                                    {model.id}
                                  </div>
                                </div>
                              </div>
                            </td>

                            <td className="px-5 py-4 sm:px-6">
                              <div className="flex items-center gap-2.5">
                                <button
                                  type="button"
                                  role="switch"
                                  aria-checked={model.enabled}
                                  aria-label={`Ativar ou desativar ${model.shortLabel}`}
                                  onClick={() =>
                                    handleModelUpdate(model.id, { enabled: !model.enabled })
                                  }
                                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                                    model.enabled ? 'bg-acid' : 'bg-white/10'
                                  }`}
                                >
                                  <span
                                    className={`absolute left-1 top-1 inline-block h-4 w-4 rounded-full bg-ink-950 shadow-sm transition-transform duration-200 ease-[var(--ease-out)] motion-reduce:transition-none ${
                                      model.enabled ? 'translate-x-5' : 'translate-x-0'
                                    }`}
                                  />
                                </button>
                                <span className="text-xs text-fog">
                                  {model.enabled ? 'Ativo' : 'Desativado'}
                                </span>
                              </div>
                            </td>

                            <td className="px-5 py-4 sm:px-6">
                              <select
                                value={model.minPlan}
                                onChange={(event) =>
                                  handleModelUpdate(model.id, {
                                    minPlan: event.target.value as PlanTier,
                                  })
                                }
                                aria-label={`Plano mínimo para ${model.shortLabel}`}
                                className="field select-field min-h-9 py-1.5 text-xs"
                              >
                                {PLAN_OPTIONS.map((option) => (
                                  <option key={option.value} value={option.value}>
                                    {option.label}
                                  </option>
                                ))}
                              </select>
                            </td>

                            <td className="px-5 py-4 sm:px-6">
                              <select
                                value={model.fallbackModelId ?? ''}
                                onChange={(event) =>
                                  handleModelUpdate(model.id, {
                                    fallbackModelId: event.target.value || null,
                                  })
                                }
                                aria-label={`Fallback automático para ${model.shortLabel}`}
                                className="field select-field min-h-9 max-w-[260px] py-1.5 font-mono text-[0.68rem]"
                              >
                                <option value="">Sem fallback</option>
                                {models
                                  .filter((other) => other.id !== model.id)
                                  .map((other) => (
                                    <option key={other.id} value={other.id}>
                                      {other.shortLabel}
                                    </option>
                                  ))}
                              </select>
                            </td>

                            <td className="px-5 py-4 text-right font-mono text-xs tabular-nums text-fog sm:px-6">
                              ${model.costPer1kOutputUsd.toFixed(4)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            )}

            {activeTab === 'users' && (
              <section className="surface mt-8 overflow-hidden rounded-[24px]">
                <div className="flex flex-col gap-4 border-b border-white/10 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
                  <div>
                    <h2 className="text-base font-medium tracking-[-0.02em] text-paper">
                      Contas da plataforma
                    </h2>
                    <p className="mt-1 text-xs leading-relaxed text-fog tabular-nums">
                      {usersData.total.toLocaleString('pt-BR')} contas encontradas · Adicione
                      créditos, altere planos ou suspenda contas.
                    </p>
                  </div>

                  <div className="relative w-full sm:w-72">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-dim" />
                    <input
                      type="search"
                      aria-label="Buscar usuários por e-mail ou nome"
                      value={searchQuery}
                      onChange={(event) => {
                        setSearchQuery(event.target.value);
                        setUsersPage(1);
                      }}
                      placeholder="Buscar por e-mail ou nome"
                      className="field min-h-10 py-2 pl-9 pr-3 text-xs"
                    />
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full min-w-[900px] border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b border-white/10">
                        {[
                          'Usuário',
                          'Plano',
                          'Saldo de mensagens',
                          'Status',
                          'Ações rápidas',
                        ].map((label, index) => (
                          <th
                            key={label}
                            className={`px-5 py-3.5 font-mono text-[0.56rem] font-medium uppercase tracking-[0.14em] text-dim sm:px-6 ${
                              index >= 2 ? 'text-right' : ''
                            }`}
                          >
                            {label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {usersLoading && usersData.users.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="px-6 py-12">
                            <div className="skeleton mx-auto h-9 w-48 rounded-full" />
                          </td>
                        </tr>
                      ) : usersData.users.length === 0 ? (
                        <tr>
                          <td
                            colSpan={5}
                            className="px-6 py-14 text-center text-sm text-fog"
                          >
                            Nenhum usuário encontrado com esse critério de busca.
                          </td>
                        </tr>
                      ) : (
                        usersData.users.map((account) => (
                          <tr
                            key={account.id}
                            className="border-b border-white/[0.06] last:border-0 hover:bg-white/[0.02]"
                          >
                            <td className="px-5 py-4 sm:px-6">
                              <div className="flex items-center gap-3">
                                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/[0.04] font-mono text-[0.58rem] text-paper">
                                  {initials(account.name)}
                                </span>
                                <div className="min-w-0">
                                  <div className="flex items-center gap-2 font-medium text-paper">
                                    <span className="truncate">{account.name}</span>
                                    {account.role === 'ADMIN' && (
                                      <span className="shrink-0 font-mono text-[0.55rem] uppercase tracking-[0.12em] text-acid">
                                        admin
                                      </span>
                                    )}
                                  </div>
                                  <div className="truncate text-xs text-dim">
                                    {account.email}
                                  </div>
                                </div>
                              </div>
                            </td>

                            <td className="px-5 py-4 sm:px-6">
                              <select
                                value={account.plan}
                                onChange={(event) =>
                                  handleUserUpdate(
                                    account.id,
                                    { plan: event.target.value as PlanTier },
                                    `Plano de ${account.email} alterado para ${event.target.value}.`,
                                  )
                                }
                                aria-label={`Alterar plano de ${account.email}`}
                                className="field select-field min-h-9 py-1.5 text-xs"
                              >
                                {PLAN_OPTIONS.map((option) => (
                                  <option key={option.value} value={option.value}>
                                    {option.label}
                                  </option>
                                ))}
                              </select>
                            </td>

                            <td className="px-5 py-4 text-right font-mono text-xs tabular-nums text-paper sm:px-6">
                              {account.messageCredits.toLocaleString('pt-BR')} /{' '}
                              {account.monthlyLimit.toLocaleString('pt-BR')}
                            </td>

                            <td className="px-5 py-4 text-xs font-medium sm:px-6">
                              {account.status === 'ACTIVE' ? (
                                <span className="inline-flex items-center gap-1.5 text-acid">
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                  <span>Ativo</span>
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1.5 text-red-300">
                                  <Ban className="h-3.5 w-3.5" />
                                  <span>Banido</span>
                                </span>
                              )}
                            </td>

                            <td className="px-5 py-4 sm:px-6">
                              <div className="flex items-center justify-end gap-2">
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleUserUpdate(
                                      account.id,
                                      { addCredits: 500 },
                                      `+500 mensagens creditadas para ${account.email}.`,
                                    )
                                  }
                                  className="btn btn-secondary btn-sm min-h-8"
                                >
                                  <Plus className="h-3 w-3" />
                                  <span>500</span>
                                </button>

                                <button
                                  type="button"
                                  disabled={account.id === user.id}
                                  onClick={() =>
                                    handleUserUpdate(
                                      account.id,
                                      {
                                        status:
                                          account.status === 'ACTIVE' ? 'BANNED' : 'ACTIVE',
                                      },
                                      account.status === 'ACTIVE'
                                        ? `Conta ${account.email} suspensa.`
                                        : `Conta ${account.email} reativada.`,
                                    )
                                  }
                                  className={`btn btn-sm min-h-8 disabled:opacity-35 ${
                                    account.status === 'ACTIVE'
                                      ? 'border border-red-400/20 bg-red-500/[0.06] text-red-200'
                                      : 'border border-acid/25 bg-acid/[0.06] text-acid'
                                  }`}
                                >
                                  {account.status === 'ACTIVE' ? 'Banir' : 'Reativar'}
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>

                <div className="flex items-center justify-between border-t border-white/10 px-5 py-3.5 text-xs text-fog sm:px-6">
                  <span className="tabular-nums">
                    Página {usersData.page} de {usersData.totalPages}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={usersData.page <= 1}
                      onClick={() => setUsersPage((page) => Math.max(1, page - 1))}
                      className="btn btn-secondary btn-sm min-h-8 disabled:opacity-35"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                      <span>Anterior</span>
                    </button>
                    <button
                      type="button"
                      disabled={usersData.page >= usersData.totalPages}
                      onClick={() =>
                        setUsersPage((page) => Math.min(usersData.totalPages, page + 1))
                      }
                      className="btn btn-secondary btn-sm min-h-8 disabled:opacity-35"
                    >
                      <span>Próxima</span>
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </section>
            )}

            {activeTab === 'settings' && (
              <form
                onSubmit={handleSaveSettings}
                className="mt-8 max-w-3xl space-y-8 rounded-[24px] border border-white/10 bg-white/[0.02] p-5 sm:p-7"
              >
                {!settings && loading ? (
                  <div className="space-y-4">
                    <div className="skeleton h-10 w-48 rounded-xl" />
                    <div className="skeleton h-24 rounded-2xl" />
                    <div className="skeleton h-24 rounded-2xl" />
                  </div>
                ) : !settings ? (
                  <div className="py-10 text-center text-sm text-fog">
                    Não foi possível carregar as configurações. Use “Atualizar dados” para
                    tentar novamente.
                  </div>
                ) : (
                  <>
                    <section className="space-y-4 border-b border-white/10 pb-8">
                      <div>
                        <h2 className="text-base font-medium tracking-[-0.02em] text-paper">
                          Motor & credenciais
                        </h2>
                        <p className="mt-1 text-xs leading-relaxed text-fog">
                          Credenciais mantidas apenas no backend. A chave nunca é exposta ao
                          navegador do usuário.
                        </p>
                      </div>

                      <div>
                        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                          <label htmlFor="cfg-aiml-key" className="field-label mb-0">
                            Chave AIMLAPI_KEY
                          </label>
                          {settings.hasApiKey ? (
                            <span className="font-mono text-[0.6rem] text-acid">
                              Configurada ({settings.apiKeyPreview})
                              {settings.envFallbackActive ? ' · via env' : ' · painel'}
                            </span>
                          ) : (
                            <span className="font-mono text-[0.6rem] uppercase tracking-[0.1em] text-amber-300">
                              Chave não configurada
                            </span>
                          )}
                        </div>

                        <div className="flex gap-2">
                          <div className="relative min-w-0 flex-1">
                            <KeyRound className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-dim" />
                            <input
                              id="cfg-aiml-key"
                              type="password"
                              autoComplete="off"
                              value={apiKeyInput}
                              onChange={(event) => setApiKeyInput(event.target.value)}
                              placeholder="Cole uma nova chave ou deixe vazio para manter a atual"
                              className="field pl-10 font-mono text-[0.72rem]"
                            />
                          </div>
                          {settings.hasApiKey && !settings.envFallbackActive && (
                            <button
                              type="button"
                              disabled={savingSettings}
                              onClick={handleClearApiKeyOverride}
                              className="btn btn-secondary btn-sm shrink-0"
                            >
                              Usar env
                            </button>
                          )}
                        </div>
                        <p className="mt-2 text-[0.68rem] leading-relaxed text-dim">
                          Fallback automático para{' '}
                          <code className="font-mono text-fog">process.env.AIMLAPI_KEY</code>{' '}
                          quando nenhuma chave manual estiver configurada.
                        </p>
                      </div>
                    </section>

                    <section className="space-y-5 border-b border-white/10 pb-8">
                      <div>
                        <h2 className="text-base font-medium tracking-[-0.02em] text-paper">
                          Memória da conversa
                        </h2>
                        <p className="mt-1 text-xs leading-relaxed text-fog">
                          Quantidade de mensagens recentes enviadas à API em cada requisição.
                        </p>
                      </div>

                      <div>
                        <div className="mb-2 flex items-center justify-between gap-3">
                          <label htmlFor="cfg-context-window" className="field-label mb-0">
                            Janela de contexto
                          </label>
                          <span className="font-mono text-sm font-medium tabular-nums text-acid">
                            {contextWindow} mensagens
                          </span>
                        </div>
                        <input
                          id="cfg-context-window"
                          type="range"
                          min={2}
                          max={40}
                          step={2}
                          value={contextWindow}
                          onChange={(event) => setContextWindow(Number(event.target.value))}
                          className="w-full accent-[#c9f56f]"
                        />
                        <div className="mt-1 flex justify-between font-mono text-[0.58rem] tabular-nums text-dim">
                          <span>2 msgs</span>
                          <span>Padrão: 12</span>
                          <span>40 msgs</span>
                        </div>
                      </div>
                    </section>

                    <section className="space-y-5 border-b border-white/10 pb-8">
                      <div>
                        <h2 className="text-base font-medium tracking-[-0.02em] text-paper">
                          Câmbio de referência
                        </h2>
                        <p className="mt-1 text-xs leading-relaxed text-fog">
                          Usado para converter o custo estimado da API em reais e calcular
                          margem.
                        </p>
                      </div>

                      <div className="max-w-xs">
                        <label htmlFor="cfg-usd-rate" className="field-label">
                          US$ 1 em R$
                        </label>
                        <input
                          id="cfg-usd-rate"
                          type="number"
                          step="0.05"
                          min="2"
                          max="15"
                          value={usdRate}
                          onChange={(event) => setUsdRate(Number(event.target.value))}
                          className="field font-mono tabular-nums"
                        />
                      </div>
                    </section>

                    <section className="space-y-4">
                      <div>
                        <h2 className="text-base font-medium tracking-[-0.02em] text-paper">
                          Instrução padrão
                        </h2>
                        <p className="mt-1 text-xs leading-relaxed text-fog">
                          Injetada no servidor antes do histórico do usuário em todas as
                          requisições de chat.
                        </p>
                      </div>
                      <div>
                        <label htmlFor="cfg-system-prompt" className="field-label">
                          System Prompt oculto (PT-BR)
                        </label>
                        <textarea
                          id="cfg-system-prompt"
                          rows={6}
                          value={systemPrompt}
                          onChange={(event) => setSystemPrompt(event.target.value)}
                          className="field font-mono text-[0.72rem] leading-relaxed"
                        />
                      </div>
                    </section>

                    <div className="flex items-center justify-end pt-2">
                      <button
                        type="submit"
                        disabled={savingSettings}
                        className="btn btn-primary"
                      >
                        <Save className="h-4 w-4" />
                        <span>
                          {savingSettings ? 'Salvando...' : 'Salvar configurações'}
                        </span>
                      </button>
                    </div>
                  </>
                )}
              </form>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
