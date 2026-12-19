import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Eye,
  EyeOff,
  LoaderCircle,
  Lock,
  Mail,
  User as UserIcon,
  X,
} from 'lucide-react';
import type { UserProfile } from '../shared/catalog';
import {
  ApiError,
  loginWithEmail,
  registerWithEmail,
  requestPasswordReset,
} from '../lib/api';
import { Modal } from './ui/Modal';

interface AuthModalProps {
  open: boolean;
  initialMode?: 'login' | 'register';
  onClose: () => void;
  onAuthenticated: (user: UserProfile) => void;
}

export function AuthModal({
  open,
  initialMode = 'login',
  onClose,
  onAuthenticated,
}: AuthModalProps) {
  const [mode, setMode] = useState<'login' | 'register'>(initialMode);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [forgotMode, setForgotMode] = useState(false);
  const [forgotSent, setForgotSent] = useState<string | null>(null);
  const [forgotDevLink, setForgotDevLink] = useState<string | null>(null);
  const openRef = useRef(open);

  openRef.current = open;

  useEffect(() => {
    if (!open) return;
    setMode(initialMode);
    setError(null);
    setLoading(false);
    setShowPassword(false);
    setPassword('');
    setForgotMode(false);
    setForgotSent(null);
    setForgotDevLink(null);
  }, [open, initialMode]);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setLoading(true);
    try {
      if (forgotMode) {
        const response = await requestPasswordReset(email);
        if (!openRef.current) return;
        setForgotSent(response.message);
        setForgotDevLink(response.devResetLink ?? null);
        return;
      }

      const response =
        mode === 'register'
          ? await registerWithEmail(name, email, password)
          : await loginWithEmail(email, password);
      if (!openRef.current) return;
      onAuthenticated(response.user);
      onClose();
    } catch (err) {
      if (!openRef.current) return;
      setError(err instanceof ApiError ? err.message : 'Erro ao autenticar. Tente novamente.');
    } finally {
      if (openRef.current) setLoading(false);
    }
  }

  function changeMode(nextMode: 'login' | 'register') {
    setMode(nextMode);
    setError(null);
    setForgotMode(false);
    setForgotSent(null);
    setForgotDevLink(null);
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      labelledBy="auth-modal-title"
      panelClassName="max-w-[460px]"
    >
      <div className="px-6 pt-7 sm:px-8 sm:pt-8">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="eyebrow">Acesso LivreAI</p>
            <h2
              id="auth-modal-title"
              className="mt-3 font-display text-[2.35rem] leading-[0.9] tracking-[-0.03em] text-paper"
            >
              {forgotMode
                ? 'Recuperar acesso.'
                : mode === 'login'
                  ? 'Bem-vindo de volta.'
                  : 'Comece sem cartão.'}
            </h2>
            <p className="mt-3 max-w-[36ch] text-sm leading-relaxed text-fog">
              {forgotMode
                ? 'Informe seu e-mail e enviaremos um link para criar uma nova senha.'
                : mode === 'login'
                  ? 'Acesse seus créditos e continue de onde parou.'
                  : 'Crie sua conta e receba 10 mensagens grátis para testar agora.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar janela de autenticação"
            className="icon-btn -mr-1 -mt-1 shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {!forgotMode && (
      <div className="mt-7 px-6 sm:px-8">
        <div
          role="group"
          aria-label="Escolha entre entrar ou criar uma conta"
          className="relative grid grid-cols-2 rounded-full border border-white/10 bg-ink-950/60 p-1"
        >
          <span
            aria-hidden="true"
            className={`pointer-events-none absolute inset-y-1 left-1 w-[calc(50%-0.25rem)] rounded-full bg-white/[0.07] shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] transition-transform duration-200 ease-[var(--ease-out)] motion-reduce:transition-none ${
              mode === 'register' ? 'translate-x-full' : 'translate-x-0'
            }`}
          />
          <button
            type="button"
            aria-pressed={mode === 'login'}
            onClick={() => changeMode('login')}
            className={`relative z-10 rounded-full py-2.5 text-xs font-medium transition-colors ${
              mode === 'login' ? 'text-paper' : 'text-dim hover:text-paper'
            }`}
          >
            Já tenho conta
          </button>
          <button
            type="button"
            aria-pressed={mode === 'register'}
            onClick={() => changeMode('register')}
            className={`relative z-10 rounded-full py-2.5 text-xs font-medium transition-colors ${
              mode === 'register' ? 'text-paper' : 'text-dim hover:text-paper'
            }`}
          >
            Criar conta grátis
          </button>
        </div>
      </div>
      )}

      {error && (
        <div
          role="alert"
          className="mx-6 mt-5 flex items-start gap-2.5 rounded-2xl border border-red-500/20 bg-red-500/[0.07] px-4 py-3 text-xs leading-relaxed text-red-200 sm:mx-8"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {forgotMode && forgotSent ? (
        <div className="mt-6 px-6 pb-7 sm:px-8 sm:pb-8">
          <p className="text-sm leading-relaxed text-fog">{forgotSent}</p>
          {forgotDevLink && (
            <p className="mt-3 break-all text-xs leading-relaxed text-dim">
              SMTP não configurado (ambiente local):{' '}
              <a href={forgotDevLink} className="text-acid underline">
                abrir link de redefinição
              </a>
            </p>
          )}
          <button
            type="button"
            onClick={() => changeMode('login')}
            className="btn btn-secondary btn-sm mt-5 w-full"
          >
            Voltar para entrar
          </button>
        </div>
      ) : (
      <form onSubmit={handleSubmit} className="mt-6 space-y-4 px-6 sm:px-8">
        {!forgotMode && mode === 'register' && (
          <div>
            <label htmlFor="auth-name" className="field-label">
              Nome completo
            </label>
            <div className="group relative">
              <UserIcon className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-dim transition-colors group-focus-within:text-acid" />
              <input
                id="auth-name"
                type="text"
                required
                minLength={2}
                autoComplete="name"
                autoFocus
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Como podemos te chamar"
                className="field pl-10"
              />
            </div>
          </div>
        )}

        <div>
          <label htmlFor="auth-email" className="field-label">
            E-mail
          </label>
          <div className="group relative">
            <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-dim transition-colors group-focus-within:text-acid" />
            <input
              id="auth-email"
              type="email"
              required
              autoComplete="email"
              autoFocus={mode === 'login'}
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="voce@empresa.com.br"
              className="field pl-10"
            />
          </div>
        </div>

        {!forgotMode && (
        <div>
          <label htmlFor="auth-password" className="field-label">
            Senha
          </label>
          <div className="group relative">
            <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-dim transition-colors group-focus-within:text-acid" />
            <input
              id="auth-password"
              type={showPassword ? 'text' : 'password'}
              required
              minLength={6}
              autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="Mínimo 6 caracteres"
              className="field px-10"
            />
            <button
              type="button"
              onClick={() => setShowPassword((visible) => !visible)}
              aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
              aria-pressed={showPassword}
              className="absolute right-2.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full text-dim transition-colors hover:text-paper"
            >
              {showPassword ? (
                <EyeOff className="h-4 w-4" />
              ) : (
                <Eye className="h-4 w-4" />
              )}
            </button>
          </div>
        </div>
        )}

        {!forgotMode && mode === 'login' && (
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => {
                setForgotMode(true);
                setError(null);
                setForgotSent(null);
                setForgotDevLink(null);
              }}
              className="text-xs text-fog transition-colors hover:text-paper"
            >
              Esqueci minha senha
            </button>
          </div>
        )}

        <button
          type="submit"
          disabled={loading}
          className="btn btn-primary w-full"
        >
          {loading && <LoaderCircle className="h-4 w-4 animate-spin motion-reduce:animate-none" />}
          <span>
            {loading
              ? 'Autenticando...'
              : forgotMode
                ? 'Enviar link de redefinição'
                : mode === 'login'
                  ? 'Entrar no chat'
                  : 'Criar conta e testar grátis'}
          </span>
          {!loading && <ArrowRight className="btn-arrow h-4 w-4" />}
        </button>

        {forgotMode && (
          <button
            type="button"
            onClick={() => changeMode('login')}
            className="w-full text-center text-xs text-fog transition-colors hover:text-paper"
          >
            Voltar para entrar
          </button>
        )}
      </form>
      )}
    </Modal>
  );
}
