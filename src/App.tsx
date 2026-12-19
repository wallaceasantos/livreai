import React, { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import {
  DEFAULT_MODELS,
  PLANS,
  PROMPT_TEMPLATES,
  type ModelDefinition,
  type PlanDefinition,
  type PlanTier,
  type PromptTemplate,
  type UserProfile,
} from './shared/catalog';
import { fetchCatalog, fetchCurrentUser, logoutSession } from './lib/api';
import { LandingPage } from './components/LandingPage';
import { AuthModal } from './components/AuthModal';
import { PixCheckoutModal } from './components/PixCheckoutModal';
import { ResetPasswordPage, VerifyEmailPage } from './components/AuthActionPages';
import { BrandMark } from './components/ui/BrandMark';
import { LoaderCircle } from 'lucide-react';

const ChatWorkspace = lazy(() =>
  import('./components/ChatWorkspace').then((module) => ({ default: module.ChatWorkspace })),
);
const AdminDashboard = lazy(() =>
  import('./components/AdminDashboard').then((module) => ({ default: module.AdminDashboard })),
);

type AppRoute = 'landing' | 'chat' | 'admin' | 'verify-email' | 'reset-password';

const ROUTE_TITLES: Record<AppRoute, string> = {
  landing: 'LivreAI — As Melhores IAs Sem Censura do Mundo, em Português e no Pix',
  chat: 'Chat — LivreAI',
  admin: 'Console administrativo — LivreAI',
  'verify-email': 'Confirmar e-mail — LivreAI',
  'reset-password': 'Redefinir senha — LivreAI',
};

function RouteStatus({
  title,
  description,
  actionLabel,
  onAction,
  busy = false,
}: {
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
  busy?: boolean;
}) {
  return (
    <div className="page-stage bg-stage flex min-h-dvh flex-col items-center justify-center px-6 text-center text-paper">
      <BrandMark size="lg" />
      <h1 className="mt-7 font-display text-[clamp(2.2rem,5vw,3.2rem)] leading-[0.92] tracking-[-0.03em] text-paper">
        {title}
      </h1>
      <p className="mt-3 max-w-sm text-sm leading-relaxed text-fog">{description}</p>
      {actionLabel && onAction && (
        <button type="button" onClick={onAction} className="btn btn-secondary mt-6">
          {actionLabel}
        </button>
      )}
      {busy && (
        <div
          role="status"
          className="mt-6 flex items-center gap-2 text-xs text-fog"
        >
          <LoaderCircle className="h-4 w-4 animate-spin text-acid motion-reduce:animate-none" />
          <span>Carregando...</span>
        </div>
      )}
    </div>
  );
}

function parseRouteFromPath(pathname: string): AppRoute {
  if (pathname.startsWith('/verificar-email')) return 'verify-email';
  if (pathname.startsWith('/redefinir-senha')) return 'reset-password';
  if (pathname.startsWith('/chat')) return 'chat';
  if (pathname.startsWith('/admin')) return 'admin';
  return 'landing';
}

function getQueryToken(): string {
  return new URLSearchParams(window.location.search).get('token') ?? '';
}

export default function App() {
  const [route, setRoute] = useState<AppRoute>(() => parseRouteFromPath(window.location.pathname));
  const [plans, setPlans] = useState<PlanDefinition[]>(PLANS);
  const [models, setModels] = useState<ModelDefinition[]>(DEFAULT_MODELS);
  const [promptTemplates, setPromptTemplates] = useState<PromptTemplate[]>(PROMPT_TEMPLATES);

  const [user, setUser] = useState<UserProfile | null>(null);
  const [checkingSession, setCheckingSession] = useState<boolean>(true);

  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<'login' | 'register'>('login');
  const [pendingRouteAfterAuth, setPendingRouteAfterAuth] = useState<AppRoute | null>(null);
  const [pendingPixPlanAfterAuth, setPendingPixPlanAfterAuth] = useState<PlanTier | null>(null);

  const [pixModalOpen, setPixModalOpen] = useState(false);
  const [pixModalPlan, setPixModalPlan] = useState<PlanTier>('PRO');

  const navigate = useCallback((next: AppRoute) => {
    setRoute(next);
    const targetPath = next === 'landing' ? '/' : `/${next}`;
    if (window.location.pathname !== targetPath) {
      window.history.pushState({}, '', targetPath);
    }
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  useEffect(() => {
    const onPopState = () => setRoute(parseRouteFromPath(window.location.pathname));
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    document.title = ROUTE_TITLES[route];
  }, [route]);

  // Restaura a sessão a partir do cookie httpOnly ao carregar/recarregar a página
  useEffect(() => {
    let active = true;
    fetchCurrentUser()
      .then((data) => {
        if (active) setUser(data.user);
      })
      .catch(() => {
        // Sem sessão válida
      })
      .finally(() => {
        if (active) setCheckingSession(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // Carrega catálogo público ao iniciar
  useEffect(() => {
    let active = true;
    fetchCatalog()
      .then((data) => {
        if (!active) return;
        setPlans(data.plans);
        setModels(data.models);
        setPromptTemplates(data.promptTemplates);
      })
      .catch((err) => {
        console.error('[LivreAI] Falha ao carregar catálogo:', err);
      });
    return () => {
      active = false;
    };
  }, []);

  function handleStartChat() {
    if (user) {
      navigate('chat');
      return;
    }
    setPendingRouteAfterAuth('chat');
    setAuthModalMode('register');
    setAuthModalOpen(true);
  }

  function handleOpenAdmin() {
    if (user?.role === 'ADMIN') {
      navigate('admin');
      return;
    }
    setPendingRouteAfterAuth('admin');
    setAuthModalMode('login');
    setAuthModalOpen(true);
  }

  function handleSelectPaidPlan(plan: PlanTier) {
    if (user) {
      setPixModalPlan(plan);
      setPixModalOpen(true);
      return;
    }
    setPendingPixPlanAfterAuth(plan);
    setAuthModalMode('register');
    setAuthModalOpen(true);
  }

  function handleAuthenticated(authedUser: UserProfile) {
    setUser(authedUser);
    if (pendingPixPlanAfterAuth) {
      const plan = pendingPixPlanAfterAuth;
      setPendingPixPlanAfterAuth(null);
      setPixModalPlan(plan);
      setPixModalOpen(true);
      return;
    }
    if (pendingRouteAfterAuth) {
      const target = pendingRouteAfterAuth;
      setPendingRouteAfterAuth(null);
      if (target === 'admin' && authedUser.role !== 'ADMIN') {
        navigate('chat');
      } else {
        navigate(target);
      }
    } else if (authedUser.role === 'ADMIN') {
      navigate('admin');
    } else {
      navigate('chat');
    }
  }

  async function handleLogout() {
    try {
      await logoutSession();
    } catch {
      // Mesmo com falha de rede, limpamos o estado local
    }
    setUser(null);
    navigate('landing');
  }

  function handleRequestAccess() {
    setPendingRouteAfterAuth(route === 'admin' ? 'admin' : 'chat');
    setAuthModalMode('login');
    setAuthModalOpen(true);
  }

  return (
    <>
      {route === 'landing' && (
        <LandingPage
          plans={plans}
          models={models}
          user={user}
          onStartChat={handleStartChat}
          onSelectPaidPlan={handleSelectPaidPlan}
          onOpenAuth={(mode) => {
            setAuthModalMode(mode);
            setAuthModalOpen(true);
          }}
        />
      )}

      {route === 'verify-email' && (
        <VerifyEmailPage
          token={getQueryToken()}
          hasSession={Boolean(user)}
          onContinue={() => {
            if (user) {
              navigate(user.role === 'ADMIN' ? 'admin' : 'chat');
            } else {
              navigate('landing');
            }
          }}
        />
      )}

      {route === 'reset-password' && (
        <ResetPasswordPage
          token={getQueryToken()}
          onDone={() => {
            navigate('landing');
            setAuthModalMode('login');
            setAuthModalOpen(true);
          }}
        />
      )}

      {route === 'chat' && (
        user ? (
          <Suspense
            fallback={
              <RouteStatus
                title="Preparando seu workspace."
                description="Carregando modelos, créditos e seu histórico local."
                busy
              />
            }
          >
            <ChatWorkspace
              user={user}
              models={models}
              promptTemplates={promptTemplates}
              onNavigateAdmin={handleOpenAdmin}
              onOpenPixCheckout={(plan) => {
                setPixModalPlan(plan);
                setPixModalOpen(true);
              }}
              onUserCreditsUpdated={(patch) => {
                setUser((prev) => (prev ? { ...prev, ...patch } : prev));
              }}
              onLogout={handleLogout}
            />
          </Suspense>
        ) : checkingSession ? (
          <RouteStatus
            title="Preparando seu workspace."
            description="Verificando sua sessão..."
            busy
          />
        ) : (
          <RouteStatus
            title="Entre para continuar."
            description="Sua sessão expirou ou você ainda não entrou. Faça login para abrir o workspace."
            actionLabel="Entrar na conta"
            onAction={handleRequestAccess}
          />
        )
      )}

      {route === 'admin' && (
        checkingSession && !user ? (
          <RouteStatus
            title="Carregando o console."
            description="Verificando permissões..."
            busy
          />
        ) : user && user.role === 'ADMIN' ? (
          <Suspense
            fallback={
              <RouteStatus
                title="Carregando o console."
                description="Verificando permissões e reunindo os dados da operação."
                busy
              />
            }
          >
            <AdminDashboard
              user={user}
              onNavigateChat={() => navigate('chat')}
              onLogout={handleLogout}
              onModelsChanged={(updatedModels) => setModels(updatedModels)}
            />
          </Suspense>
        ) : (
          <RouteStatus
            title="Acesso restrito."
            description="O console administrativo é exclusivo para administradores da LivreAI."
            actionLabel="Entrar como administrador"
            onAction={handleRequestAccess}
          />
        )
      )}

      <AuthModal
        open={authModalOpen}
        initialMode={authModalMode}
        onClose={() => setAuthModalOpen(false)}
        onAuthenticated={handleAuthenticated}
      />

      <PixCheckoutModal
        open={pixModalOpen}
        initialPlan={pixModalPlan}
        plans={plans}
        currentPlan={user?.plan ?? null}
        onClose={() => setPixModalOpen(false)}
        onPaymentApproved={(updatedUser) => {
          setUser(updatedUser);
        }}
      />
    </>
  );
}
