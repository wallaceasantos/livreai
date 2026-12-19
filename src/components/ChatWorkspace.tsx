import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  BrainCircuit,
  Check,
  ChevronDown,
  Copy,
  Crown,
  Eraser,
  EyeOff,
  Gauge,
  Layers,
  Lock,
  LogOut,
  Menu,
  MessageSquare,
  PenLine,
  Plus,
  RotateCcw,
  Send,
  ShieldCheck,
  Square,
  Trash2,
  Wind,
  X,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  hasPlanAccess,
  type ModelDefinition,
  type PlanTier,
  type PromptTemplate,
  type UserProfile,
} from '../shared/catalog';
import { ApiError, resendVerificationEmail, streamChatRequest } from '../lib/api';
import { cleanLabel, firstName } from '../lib/display';
import { BrandMark } from './ui/BrandMark';
import { MarkdownRenderer } from './MarkdownRenderer';

export interface ChatMessageItem {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  modelId?: string;
  fallbackUsed?: boolean;
  createdAt: string;
}

export interface ConversationItem {
  id: string;
  title: string;
  modelId: string;
  updatedAt: string;
  messages: ChatMessageItem[];
}

const STORAGE_KEY = 'livreai_conversations_v1';

const PLAN_NAMES: Record<PlanTier, string> = {
  FREE: 'Grátis',
  STARTER: 'Starter',
  PRO: 'Pro',
  VIP: 'VIP',
};

const MODEL_ICONS: Record<string, LucideIcon> = {
  'aimlapi/qwen4-35b-a3b-uncensored': Gauge,
  'aimlapi/inkling-2-mini-uncensored': Wind,
  'aimlapi/deepseek-v4.1-flash-uncensored': BrainCircuit,
  'cognitivecomputations/dolphin-venice': PenLine,
  'aimlapi/ergo-1.0-uncensored': Crown,
};

function modelIcon(modelId?: string): LucideIcon {
  return (modelId && MODEL_ICONS[modelId]) || Layers;
}

function loadSavedConversations(): ConversationItem[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveConversations(items: ConversationItem[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  } catch {
    // ignore storage quota errors
  }
}

interface ChatWorkspaceProps {
  user: UserProfile;
  models: ModelDefinition[];
  promptTemplates: PromptTemplate[];
  onNavigateAdmin: () => void;
  onOpenPixCheckout: (plan: PlanTier) => void;
  onUserCreditsUpdated: (patch: {
    messageCredits: number;
    monthlyLimit: number;
    ergoUsedThisMonth: number;
  }) => void;
  onLogout: () => void;
}

export function ChatWorkspace({
  user,
  models,
  promptTemplates,
  onNavigateAdmin,
  onOpenPixCheckout,
  onUserCreditsUpdated,
  onLogout,
}: ChatWorkspaceProps) {
  const [conversations, setConversations] = useState<ConversationItem[]>(() =>
    loadSavedConversations(),
  );
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [ghostMode, setGhostMode] = useState(false);
  const [ghostMessages, setGhostMessages] = useState<ChatMessageItem[]>([]);
  const [selectedModelId, setSelectedModelId] = useState<string>(
    models[0]?.id ?? 'aimlapi/qwen4-35b-a3b-uncensored',
  );
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const [inputValue, setInputValue] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [resendingVerification, setResendingVerification] = useState(false);
  const [verificationNotice, setVerificationNotice] = useState<{
    text: string;
    link?: string;
  } | null>(null);

  async function handleResendVerification() {
    setResendingVerification(true);
    setVerificationNotice(null);
    try {
      const result = await resendVerificationEmail();
      setVerificationNotice({
        text: result.emailSent
          ? 'Enviamos um novo link de confirmação para o seu e-mail.'
          : 'SMTP não configurado no servidor: use o link abaixo para confirmar.',
        link: result.devVerificationLink,
      });
    } catch (err) {
      setVerificationNotice({
        text: err instanceof ApiError ? err.message : 'Não foi possível reenviar o e-mail.',
      });
    } finally {
      setResendingVerification(false);
    }
  }

  const abortControllerRef = useRef<AbortController | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const dropdownRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const reduceMotion = useReducedMotion();

  // Garante que o modelo selecionado é acessível no plano atual.
  useEffect(() => {
    const current = models.find((model) => model.id === selectedModelId);
    if (!current || !current.enabled || !hasPlanAccess(user.plan, current.minPlan)) {
      const firstAccessible = models.find(
        (model) => model.enabled && hasPlanAccess(user.plan, model.minPlan),
      );
      if (firstAccessible) {
        setSelectedModelId(firstAccessible.id);
      }
    }
  }, [models, selectedModelId, user.plan]);

  // Salva conversas no localStorage (somente fora do Modo Fantasma).
  useEffect(() => {
    saveConversations(conversations);
  }, [conversations]);

  // Não deixa um stream continuar em segundo plano depois de sair do chat.
  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  // Fecha o dropdown ao clicar fora ou pressionar Escape.
  useEffect(() => {
    function handleOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setModelMenuOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setModelMenuOpen(false);
    }
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  // Acompanha o crescimento do textarea sem animar altura.
  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = 'auto';
    textarea.style.height = `${Math.min(textarea.scrollHeight, 176)}px`;
  }, [inputValue]);

  const activeConversation = useMemo(
    () => conversations.find((conversation) => conversation.id === activeConvId) ?? null,
    [conversations, activeConvId],
  );

  const currentMessages = ghostMode ? ghostMessages : (activeConversation?.messages ?? []);

  useEffect(() => {
    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    messagesEndRef.current?.scrollIntoView({
      behavior: prefersReduced ? 'auto' : 'smooth',
      block: 'end',
    });
  }, [currentMessages.length, isStreaming]);

  const selectedModel = models.find((model) => model.id === selectedModelId) ?? models[0];
  const SelectedModelIcon = modelIcon(selectedModel?.id);

  const creditPct =
    user.monthlyLimit > 0
      ? Math.min(100, Math.max(0, Math.round((user.messageCredits / user.monthlyLimit) * 100)))
      : 0;

  function handleNewConversation() {
    if (isStreaming) {
      abortControllerRef.current?.abort();
      setIsStreaming(false);
    }
    setErrorBanner(null);
    if (ghostMode) {
      setGhostMessages([]);
    } else {
      setActiveConvId(null);
    }
    setSidebarOpen(false);
  }

  function handleClearGhostNow() {
    if (isStreaming) {
      abortControllerRef.current?.abort();
      setIsStreaming(false);
    }
    setGhostMessages([]);
    setInputValue('');
    setErrorBanner(null);
  }

  function handleDeleteConversation(id: string, event: React.MouseEvent) {
    event.stopPropagation();
    setConversations((prev) => prev.filter((conversation) => conversation.id !== id));
    if (activeConvId === id) {
      setActiveConvId(null);
    }
  }

  function handleSelectModel(model: ModelDefinition) {
    if (!model.enabled) return;
    if (!hasPlanAccess(user.plan, model.minPlan)) {
      setModelMenuOpen(false);
      onOpenPixCheckout(model.minPlan);
      return;
    }
    setSelectedModelId(model.id);
    setModelMenuOpen(false);
  }

  async function sendPrompt(textToSend: string, overrideModelId?: string) {
    const trimmed = textToSend.trim();
    if (!trimmed || isStreaming) return;

    const targetModelId = overrideModelId ?? selectedModelId;
    const targetModel = models.find((model) => model.id === targetModelId);
    const effectiveModelId =
      targetModel && targetModel.enabled && hasPlanAccess(user.plan, targetModel.minPlan)
        ? targetModel.id
        : selectedModelId;

    setErrorBanner(null);
    setInputValue('');

    const userMsg: ChatMessageItem = {
      id: `u_${Date.now()}`,
      role: 'user',
      content: trimmed,
      createdAt: new Date().toISOString(),
    };

    const assistantMsgId = `a_${Date.now() + 1}`;
    const assistantPlaceholder: ChatMessageItem = {
      id: assistantMsgId,
      role: 'assistant',
      content: '',
      modelId: effectiveModelId,
      createdAt: new Date().toISOString(),
    };

    let historyForApi: Array<{ role: 'user' | 'assistant'; content: string }> = [];
    let convIdInUse = activeConvId;

    if (ghostMode) {
      historyForApi = [...ghostMessages, userMsg].map((message) => ({
        role: message.role,
        content: message.content,
      }));
      setGhostMessages((prev) => [...prev, userMsg, assistantPlaceholder]);
    } else if (!convIdInUse) {
      const newId = `conv_${Date.now()}`;
      const title = trimmed.length > 42 ? `${trimmed.slice(0, 42)}...` : trimmed;
      const newConversation: ConversationItem = {
        id: newId,
        title,
        modelId: effectiveModelId,
        updatedAt: new Date().toISOString(),
        messages: [userMsg, assistantPlaceholder],
      };
      convIdInUse = newId;
      setActiveConvId(newId);
      setConversations((prev) => [newConversation, ...prev]);
      historyForApi = [{ role: 'user', content: trimmed }];
    } else {
      const existing = conversations.find((conversation) => conversation.id === convIdInUse);
      historyForApi = [...(existing?.messages ?? []), userMsg].map((message) => ({
        role: message.role,
        content: message.content,
      }));
      setConversations((prev) =>
        prev.map((conversation) =>
          conversation.id === convIdInUse
            ? {
                ...conversation,
                modelId: effectiveModelId,
                updatedAt: new Date().toISOString(),
                messages: [...conversation.messages, userMsg, assistantPlaceholder],
              }
            : conversation,
        ),
      );
    }

    await executeStream(historyForApi, effectiveModelId, assistantMsgId, convIdInUse);
  }

  async function handleRegenerate() {
    if (isStreaming || currentMessages.length === 0) return;

    const lastIdx = currentMessages.length - 1;
    const lastMsg = currentMessages[lastIdx];
    const baseMessages =
      lastMsg?.role === 'assistant' ? currentMessages.slice(0, -1) : currentMessages;
    if (baseMessages.length === 0) return;

    const assistantMsgId = `a_${Date.now()}`;
    const placeholder: ChatMessageItem = {
      id: assistantMsgId,
      role: 'assistant',
      content: '',
      modelId: selectedModelId,
      createdAt: new Date().toISOString(),
    };

    const historyForApi = baseMessages.map((message) => ({
      role: message.role,
      content: message.content,
    }));

    if (ghostMode) {
      setGhostMessages([...baseMessages, placeholder]);
    } else if (activeConvId) {
      setConversations((prev) =>
        prev.map((conversation) =>
          conversation.id === activeConvId
            ? {
                ...conversation,
                updatedAt: new Date().toISOString(),
                messages: [...baseMessages, placeholder],
              }
            : conversation,
        ),
      );
    }

    await executeStream(historyForApi, selectedModelId, assistantMsgId, activeConvId);
  }

  async function executeStream(
    historyForApi: Array<{ role: 'user' | 'assistant'; content: string }>,
    modelId: string,
    assistantMsgId: string,
    convId: string | null,
  ) {
    setIsStreaming(true);
    setErrorBanner(null);
    const controller = new AbortController();
    abortControllerRef.current = controller;

    const updateAssistant = (updater: (message: ChatMessageItem) => ChatMessageItem) => {
      if (ghostMode) {
        setGhostMessages((prev) =>
          prev.map((message) =>
            message.id === assistantMsgId ? updater(message) : message,
          ),
        );
      } else if (convId) {
        setConversations((prev) =>
          prev.map((conversation) =>
            conversation.id === convId
              ? {
                  ...conversation,
                  messages: conversation.messages.map((message) =>
                    message.id === assistantMsgId ? updater(message) : message,
                  ),
                }
              : conversation,
          ),
        );
      }
    };

    try {
      await streamChatRequest({
        modelId,
        messages: historyForApi,
        ghostMode,
        signal: controller.signal,
        onMeta: (meta) => {
          onUserCreditsUpdated({
            messageCredits: meta.remainingCredits,
            monthlyLimit: meta.monthlyLimit,
            ergoUsedThisMonth: meta.ergoUsedThisMonth,
          });
          updateAssistant((message) => ({
            ...message,
            modelId: meta.executedModelId,
            fallbackUsed: meta.fallbackUsed,
          }));
        },
        onToken: (chunk) => {
          updateAssistant((message) => ({
            ...message,
            content: message.content + chunk,
          }));
        },
        onDone: (done) => {
          onUserCreditsUpdated({
            messageCredits: done.remainingCredits,
            monthlyLimit: done.monthlyLimit,
            ergoUsedThisMonth: done.ergoUsedThisMonth,
          });
        },
      });
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') {
        return;
      }
      const message =
        err instanceof ApiError ? err.message : 'Erro ao se conectar com o servidor.';
      setErrorBanner(message);

      if (ghostMode) {
        setGhostMessages((prev) =>
          prev.filter((item) => !(item.id === assistantMsgId && item.content === '')),
        );
      } else if (convId) {
        setConversations((prev) =>
          prev.map((conversation) =>
            conversation.id === convId
              ? {
                  ...conversation,
                  messages: conversation.messages.filter(
                    (item) => !(item.id === assistantMsgId && item.content === ''),
                  ),
                }
              : conversation,
          ),
        );
      }

      if (
        err instanceof ApiError &&
        (err.code === 'INSUFFICIENT_CREDITS' || err.code === 'PLAN_UPGRADE_REQUIRED')
      ) {
        onOpenPixCheckout('PRO');
      }
    } finally {
      setIsStreaming(false);
      abortControllerRef.current = null;
    }
  }

  function handleStopStreaming() {
    abortControllerRef.current?.abort();
    setIsStreaming(false);
  }

  async function handleCopyMessage(id: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMsgId(id);
      window.setTimeout(() => setCopiedMsgId(null), 1800);
    } catch {
      // ignore clipboard restriction
    }
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      sendPrompt(inputValue);
    }
  }

  const activeTitle = ghostMode
    ? 'Sessão privada'
    : (activeConversation?.title ?? 'Nova conversa');

  return (
    <div className="flex h-dvh w-full overflow-hidden bg-ink-950 text-paper">
      {sidebarOpen && (
        <div
          aria-hidden="true"
          className="sidebar-scrim fixed inset-0 z-30 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      <aside
        aria-label="Barra lateral do workspace"
        className={`fixed inset-y-0 left-0 z-40 flex w-[292px] shrink-0 flex-col border-r border-white/10 bg-ink-900/95 backdrop-blur-2xl transition-transform duration-300 ease-[var(--ease-drawer)] motion-reduce:transition-none lg:static lg:translate-x-0 lg:bg-ink-900/60 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex items-center justify-between border-b border-white/10 px-4 py-4">
          <div className="inline-flex">
            <BrandMark size="sm" />
          </div>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            aria-label="Fechar barra lateral"
            className="icon-btn lg:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="border-b border-white/10 p-3">
          <button
            type="button"
            onClick={handleNewConversation}
            className="btn btn-primary w-full"
          >
            <Plus className="h-4 w-4" />
            <span>Nova conversa</span>
          </button>

          <div
            className={`mt-2.5 rounded-2xl border p-3 transition-colors ${
              ghostMode
                ? 'border-acid/25 bg-acid/[0.045]'
                : 'border-white/10 bg-white/[0.02]'
            }`}
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs font-medium text-paper">
                <EyeOff
                  className={`h-4 w-4 transition-colors ${
                    ghostMode ? 'text-acid' : 'text-fog'
                  }`}
                />
                <span>Modo Fantasma</span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={ghostMode}
                aria-label="Ativar ou desativar Modo Fantasma"
                onClick={() => setGhostMode((value) => !value)}
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                  ghostMode ? 'bg-acid' : 'bg-white/10'
                }`}
              >
                <span
                  className={`absolute left-1 top-1 inline-block h-4 w-4 rounded-full bg-ink-950 shadow-sm transition-transform duration-200 ease-[var(--ease-out)] motion-reduce:transition-none ${
                    ghostMode ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>
            <p className="mt-1.5 text-[11px] leading-relaxed text-fog">
              {ghostMode
                ? 'Ativo: nada desta sessão será gravado no navegador.'
                : 'Conversas salvas apenas localmente neste navegador.'}
            </p>
            {ghostMode && (
              <button
                type="button"
                onClick={handleClearGhostNow}
                className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-lg border border-red-400/20 bg-red-500/[0.06] px-2.5 py-1.5 text-[0.68rem] font-medium text-red-200 transition-colors hover:border-red-400/40 hover:bg-red-500/10"
              >
                <Eraser className="h-3 w-3" />
                Limpar tudo agora
              </button>
            )}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-3 py-4">
          <div className="mb-2 flex items-center justify-between px-2">
            <span className="eyebrow">Histórico local</span>
            <span className="font-mono text-[0.6rem] tabular-nums text-dim">
              {String(conversations.length).padStart(2, '0')}
            </span>
          </div>

          {conversations.length === 0 ? (
            <p className="px-2 py-6 text-xs leading-relaxed text-dim">
              Nenhuma conversa salva ainda. Suas mensagens ficam armazenadas somente neste
              navegador.
            </p>
          ) : (
            <ul className="space-y-1">
              {conversations.map((conversation) => {
                const isActive = !ghostMode && conversation.id === activeConvId;
                return (
                  <li
                    key={conversation.id}
                    className={`group relative rounded-xl transition-colors ${
                      isActive ? 'bg-white/[0.06]' : 'hover:bg-white/[0.035]'
                    }`}
                  >
                    {isActive && (
                      <span
                        aria-hidden="true"
                        className="absolute left-0 top-1/2 h-4 w-0.5 -translate-y-1/2 rounded-full bg-acid"
                      />
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setGhostMode(false);
                        setActiveConvId(conversation.id);
                        setSidebarOpen(false);
                      }}
                      className={`flex w-full items-center gap-2.5 rounded-xl py-2.5 pl-3 pr-10 text-left text-xs transition-colors ${
                        isActive ? 'text-paper' : 'text-fog hover:text-paper'
                      }`}
                    >
                      <MessageSquare className="h-3.5 w-3.5 shrink-0 opacity-60" />
                      <span className="truncate">{conversation.title}</span>
                    </button>
                    <button
                      type="button"
                      onClick={(event) => handleDeleteConversation(conversation.id, event)}
                      aria-label={`Excluir conversa ${conversation.title}`}
                      className="absolute right-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-dim opacity-100 transition-[opacity,background-color,color] hover:bg-red-500/10 hover:text-red-300 focus-visible:opacity-100 lg:opacity-0 lg:group-hover:opacity-100 lg:group-focus-within:opacity-100"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="border-t border-white/10 bg-ink-950/45 p-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-paper">
              Plano {PLAN_NAMES[user.plan]}
            </span>
            <span className="font-mono text-[0.62rem] tabular-nums text-fog">
              {user.messageCredits.toLocaleString('pt-BR')} /{' '}
              {user.monthlyLimit.toLocaleString('pt-BR')}
            </span>
          </div>

          <div className="credit-meter mt-2">
            <span
              style={{
                width: `${creditPct}%`,
                background: creditPct < 15 ? '#fbbf24' : undefined,
              }}
            />
          </div>

          <p className="mt-2 text-[11px] leading-relaxed text-fog">
            {user.messageCredits.toLocaleString('pt-BR')} mensagens restantes
            {user.plan === 'VIP' && ` · Ergo 1.0: ${user.ergoUsedThisMonth}/300`}
          </p>

          <button
            type="button"
            onClick={() => onOpenPixCheckout(user.plan === 'FREE' ? 'STARTER' : 'PRO')}
            className="btn btn-secondary btn-sm mt-3 w-full"
          >
            <span>Fazer upgrade ou recarregar</span>
            <ArrowUpRight className="btn-arrow h-3.5 w-3.5" />
          </button>

          <div className="mt-3 border-t border-white/10 pt-3">
            <p className="truncate text-xs text-fog" title={user.email}>
              {user.email}
            </p>
            <button
              type="button"
              onClick={onLogout}
              className="btn btn-secondary btn-sm mt-2.5 w-full"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sair da conta
            </button>
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex shrink-0 items-center justify-between gap-4 border-b border-white/10 bg-ink-950/75 px-4 py-3 backdrop-blur-xl sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label="Abrir menu lateral"
              className="icon-btn lg:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>

            <div className="relative" ref={dropdownRef}>
              <button
                type="button"
                onClick={() => setModelMenuOpen((open) => !open)}
                aria-expanded={modelMenuOpen}
                aria-controls="model-menu"
                className="flex items-center gap-2.5 rounded-full border border-white/10 bg-white/[0.03] py-1.5 pl-2 pr-3 text-sm text-paper transition-colors hover:border-white/20"
              >
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-acid/10 text-acid">
                  <SelectedModelIcon className="h-3.5 w-3.5" />
                </span>
                <span className="hidden max-w-[190px] truncate sm:inline">
                  {cleanLabel(selectedModel?.label ?? 'Rápido & Livre')}
                </span>
                <span className="sm:hidden">
                  {selectedModel?.shortLabel ?? 'Modelo'}
                </span>
                <ChevronDown
                  className={`h-3.5 w-3.5 text-fog transition-transform duration-200 ease-[var(--ease-out)] motion-reduce:transition-none ${
                    modelMenuOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              <AnimatePresence>
                {modelMenuOpen && (
                  <motion.div
                    id="model-menu"
                    initial={{
                      opacity: 0,
                      transform: reduceMotion ? 'none' : 'translateY(-4px) scale(0.97)',
                    }}
                    animate={{ opacity: 1, transform: 'translateY(0) scale(1)' }}
                    exit={{
                      opacity: 0,
                      transform: reduceMotion ? 'none' : 'translateY(-2px) scale(0.985)',
                    }}
                    transition={{ duration: 0.18, ease: [0.23, 1, 0.32, 1] }}
                    style={{ transformOrigin: 'top left' }}
                    className="absolute -left-14 top-full z-40 mt-2 max-h-[min(70dvh,540px)] w-[min(22rem,calc(100vw-2rem))] origin-top-left overflow-y-auto rounded-2xl border border-white/10 bg-ink-900 p-1.5 shadow-[0_36px_90px_-30px_rgba(0,0,0,0.95)] sm:left-0"
                  >
                    <div className="flex items-center justify-between gap-3 border-b border-white/10 px-3 py-2.5">
                      <span className="eyebrow">Escolha o motor</span>
                      <span className="font-mono text-[0.55rem] uppercase tracking-[0.12em] text-dim">
                        Plano {PLAN_NAMES[user.plan]}
                      </span>
                    </div>

                    {models.map((model) => {
                      const locked = !hasPlanAccess(user.plan, model.minPlan);
                      const isSelected = model.id === selectedModelId;
                      const Icon = modelIcon(model.id);

                      return (
                        <button
                          key={model.id}
                          type="button"
                          disabled={!model.enabled}
                          onClick={() => handleSelectModel(model)}
                          className={`mt-1 flex w-full items-start gap-3 rounded-xl px-3 py-2.5 text-left transition-colors last:mb-1 disabled:cursor-not-allowed disabled:opacity-40 ${
                            isSelected
                              ? 'bg-white/[0.06]'
                              : 'hover:bg-white/[0.04]'
                          }`}
                        >
                          <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/[0.02] text-paper">
                            <Icon className="h-3.5 w-3.5" />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="flex items-center gap-2 text-sm font-medium text-paper">
                              {cleanLabel(model.label)}
                              {locked && <Lock className="h-3 w-3 text-dim" />}
                            </span>
                            <span className="mt-0.5 block text-[0.68rem] leading-relaxed text-fog">
                              {model.description}
                            </span>
                          </span>
                          <span className="mt-0.5 shrink-0 font-mono text-[0.52rem] uppercase tracking-[0.1em] text-dim">
                            {locked ? `Plano ${PLAN_NAMES[model.minPlan]}` : model.shortLabel}
                          </span>
                        </button>
                      );
                    })}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {ghostMode && (
              <span className="hidden items-center gap-1.5 font-mono text-[0.58rem] uppercase tracking-[0.12em] text-acid sm:inline-flex">
                <EyeOff className="h-3.5 w-3.5" />
                <span>Modo Fantasma</span>
              </span>
            )}

            <div className="hidden min-w-0 items-center gap-2.5 xl:flex">
              <span aria-hidden="true" className="h-4 w-px bg-white/10" />
              <span className="max-w-[200px] truncate text-xs text-fog">{activeTitle}</span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {user.role === 'ADMIN' && (
              <button
                type="button"
                onClick={onNavigateAdmin}
                className="btn btn-secondary btn-sm"
              >
                <ShieldCheck className="h-3.5 w-3.5 text-acid" />
                <span>Painel admin</span>
              </button>
            )}
          </div>
        </header>

        {!user.emailVerified && (
          <div className="shrink-0 border-b border-amber-400/20 bg-amber-500/[0.06] px-4 py-3 sm:px-6">
            <div className="mx-auto flex max-w-3xl flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs leading-relaxed text-amber-100">
                Confirme seu e-mail para proteger sua conta. Enviamos um link para{' '}
                <span className="font-medium">{user.email}</span>.
                {verificationNotice && (
                  <span className="mt-1 block text-amber-200/80">
                    {verificationNotice.text}
                    {verificationNotice.link && (
                      <>
                        {' '}
                        <a href={verificationNotice.link} className="text-acid underline">
                          Abrir link de confirmação
                        </a>
                      </>
                    )}
                  </span>
                )}
              </p>
              <button
                type="button"
                onClick={handleResendVerification}
                disabled={resendingVerification}
                className="btn btn-secondary btn-sm shrink-0"
              >
                {resendingVerification ? 'Enviando...' : 'Reenviar e-mail'}
              </button>
            </div>
          </div>
        )}

        <div className="flex-1 overflow-y-auto">
          <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col px-4 py-7 sm:px-6 sm:py-9">
            {currentMessages.length === 0 ? (
              <div className="my-auto py-4 sm:py-8">
                <p className="eyebrow">
                  {ghostMode
                    ? 'Sessão privada · nada fica salvo'
                    : `Olá, ${firstName(user.name)}`}
                  <span className="text-dim"> / {selectedModel?.shortLabel ?? 'LivreAI'}</span>
                </p>
                <h1 className="mt-4 font-display text-[clamp(2.8rem,6vw,4.4rem)] leading-[0.88] tracking-[-0.035em] text-paper">
                  Pergunte <span className="italic text-acid">livre.</span>
                </h1>
                <p className="mt-4 max-w-[48ch] text-sm leading-relaxed text-fog">
                  Escolha um ponto de partida abaixo ou escreva sua primeira mensagem em
                  português. O contexto fica com você.
                </p>

                <div className="mt-9 flex items-center gap-3">
                  <span aria-hidden="true" className="h-px w-8 bg-white/15" />
                  <p className="eyebrow">Pontos de partida</p>
                </div>

                <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {promptTemplates.map((template, index) => (
                    <button
                      key={template.id}
                      type="button"
                      onClick={() => sendPrompt(template.prompt, template.suggestedModelId)}
                      className="lift surface group flex h-full flex-col rounded-2xl p-4 text-left"
                    >
                      <span className="flex items-center justify-between gap-3">
                        <span className="eyebrow">{template.category}</span>
                        <span className="font-mono text-[0.6rem] tabular-nums text-dim">
                          {String(index + 1).padStart(2, '0')}
                        </span>
                      </span>
                      <span className="mt-4 text-[1.02rem] font-medium leading-snug tracking-[-0.02em] text-paper transition-colors group-hover:text-acid">
                        {cleanLabel(template.title)}
                      </span>
                      <span className="mt-2 text-xs leading-relaxed text-fog">
                        {template.description}
                      </span>
                      <span className="mt-auto flex items-center gap-1.5 pt-5 font-mono text-[0.58rem] uppercase tracking-[0.14em] text-dim transition-colors group-hover:text-paper">
                        Usar prompt
                        <ArrowUpRight className="h-3 w-3" />
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="space-y-7 pb-4">
                {currentMessages.map((message, index) => {
                  const isUser = message.role === 'user';
                  const isLastAssistant =
                    !isUser && index === currentMessages.length - 1;
                  const messageModel = models.find((model) => model.id === message.modelId);
                  const MessageIcon = modelIcon(message.modelId);

                  return (
                    <div
                      key={message.id}
                      className={`message-in flex ${isUser ? 'justify-end' : 'justify-start'}`}
                    >
                      {isUser ? (
                        <div className="max-w-[86%] whitespace-pre-wrap break-words rounded-[22px] rounded-br-md border border-white/[0.06] bg-ink-800 px-4 py-3 text-sm leading-relaxed text-paper shadow-[0_24px_44px_-34px_rgba(0,0,0,0.9)]">
                          {message.content}
                        </div>
                      ) : (
                        <div className="flex w-full items-start gap-3">
                          <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/[0.03] text-acid">
                            <MessageIcon className="h-4 w-4" />
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="mb-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                              <span className="font-medium text-paper/85">
                                {cleanLabel(messageModel?.label ?? 'LivreAI')}
                              </span>
                              {message.fallbackUsed && (
                                <span className="font-mono text-[0.58rem] uppercase tracking-[0.1em] text-dim">
                                  fallback
                                </span>
                              )}
                              {isLastAssistant && isStreaming && (
                                <span className="ml-auto inline-flex items-center gap-2 font-mono text-[0.58rem] uppercase tracking-[0.14em] text-acid">
                                  Respondendo
                                  <span className="typing-dots" aria-hidden="true">
                                    <span className="typing-dot" />
                                    <span className="typing-dot" />
                                    <span className="typing-dot" />
                                  </span>
                                </span>
                              )}
                            </div>

                            <div className="rounded-[22px] border border-white/10 bg-white/[0.025] p-5 sm:p-6">
                              {message.content ? (
                                <MarkdownRenderer content={message.content} />
                              ) : (
                                <div className="flex items-center gap-2 py-1 text-sm text-fog">
                                  <span className="typing-dots" aria-hidden="true">
                                    <span className="typing-dot" />
                                    <span className="typing-dot" />
                                    <span className="typing-dot" />
                                  </span>
                                  <span>Gerando resposta...</span>
                                </div>
                              )}
                            </div>

                            {!isStreaming && message.content && (
                              <div className="mt-3 flex items-center gap-4 pl-1">
                                <button
                                  type="button"
                                  onClick={() => handleCopyMessage(message.id, message.content)}
                                  className="inline-flex items-center gap-1.5 text-xs text-dim transition-colors hover:text-paper"
                                >
                                  {copiedMsgId === message.id ? (
                                    <>
                                      <Check className="h-3.5 w-3.5 text-acid" />
                                      <span className="text-acid">Copiado</span>
                                    </>
                                  ) : (
                                    <>
                                      <Copy className="h-3.5 w-3.5" />
                                      <span>Copiar</span>
                                    </>
                                  )}
                                </button>

                                {isLastAssistant && (
                                  <button
                                    type="button"
                                    onClick={handleRegenerate}
                                    className="inline-flex items-center gap-1.5 text-xs text-dim transition-colors hover:text-paper"
                                  >
                                    <RotateCcw className="h-3.5 w-3.5" />
                                    <span>Regenerar</span>
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
                <div ref={messagesEndRef} />
              </div>
            )}
          </div>
        </div>

        {errorBanner && (
          <div className="mx-auto w-full max-w-3xl px-4 pb-2 sm:px-6">
            <div
              role="alert"
              className="flex items-center justify-between gap-3 rounded-2xl border border-red-500/20 bg-red-500/[0.07] px-4 py-2.5 text-xs leading-relaxed text-red-200"
            >
              <span className="flex items-start gap-2">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{errorBanner}</span>
              </span>
              <button
                type="button"
                onClick={() => setErrorBanner(null)}
                aria-label="Fechar aviso"
                className="shrink-0 rounded p-1 text-red-200 transition-colors hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

        <div className="shrink-0 border-t border-white/10 bg-ink-950/75 px-4 py-4 backdrop-blur-xl sm:px-6">
          <div className="mx-auto max-w-3xl">
            <div className="rounded-[24px] border border-white/10 bg-ink-900/80 p-2 shadow-[0_30px_70px_-50px_rgba(0,0,0,0.95)] transition-colors focus-within:border-acid/35">
              <textarea
                ref={textareaRef}
                rows={1}
                value={inputValue}
                onChange={(event) => setInputValue(event.target.value)}
                onKeyDown={handleKeyDown}
                disabled={isStreaming}
                placeholder={
                  user.messageCredits <= 0
                    ? 'Seu saldo acabou — recarregue no menu lateral para continuar...'
                    : 'Digite sua mensagem em português...'
                }
                className="block max-h-44 min-h-[44px] w-full resize-none overflow-y-auto bg-transparent px-3 py-2.5 text-sm leading-relaxed text-paper placeholder:text-dim focus:outline-none disabled:opacity-60"
              />

              <div className="flex items-center justify-between gap-3 px-1 pb-1">
                <span className="hidden font-mono text-[0.56rem] uppercase tracking-[0.1em] text-dim sm:inline">
                  Enter envia · Shift + Enter quebra linha
                </span>

                {isStreaming ? (
                  <button
                    type="button"
                    onClick={handleStopStreaming}
                    aria-label="Parar resposta"
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/[0.04] text-paper transition-colors hover:border-red-400/40 hover:bg-red-500/10 hover:text-red-200"
                  >
                    <Square className="h-4 w-4" />
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={!inputValue.trim() || user.messageCredits <= 0}
                    onClick={() => sendPrompt(inputValue)}
                    aria-label="Enviar mensagem"
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-acid text-ink-950 transition-colors hover:bg-acid-bright disabled:cursor-not-allowed disabled:opacity-35"
                  >
                    <Send className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>

            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[0.62rem] leading-relaxed text-dim">
              <span>
                1 mensagem = 1 crédito · O contexto é limitado pelo servidor para manter a
                velocidade.
              </span>
              {user.messageCredits <= 0 && (
                <button
                  type="button"
                  onClick={() => onOpenPixCheckout('STARTER')}
                  className="font-medium text-acid transition-colors hover:text-acid-bright"
                >
                  Recarregar via Pix
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
