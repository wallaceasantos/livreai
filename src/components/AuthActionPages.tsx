import React, { useEffect, useState } from 'react';
import { AlertCircle, ArrowRight, CheckCircle2, LoaderCircle, Lock } from 'lucide-react';
import { ApiError, resetPasswordWithToken, verifyEmailToken } from '../lib/api';
import { BrandMark } from './ui/BrandMark';

function ActionShell({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <div className="page-stage bg-stage flex min-h-dvh flex-col items-center justify-center px-6 py-12 text-center text-paper">
      <BrandMark size="lg" />
      <h1 className="mt-7 font-display text-[clamp(2.2rem,5vw,3.2rem)] leading-[0.92] tracking-[-0.03em] text-paper">
        {title}
      </h1>
      <p className="mt-3 max-w-md text-sm leading-relaxed text-fog">{description}</p>
      <div className="mt-7 w-full max-w-md">{children}</div>
    </div>
  );
}

export function VerifyEmailPage({
  token,
  hasSession,
  onContinue,
}: {
  token: string;
  hasSession: boolean;
  onContinue: () => void;
}) {
  const [status, setStatus] = useState<'loading' | 'success' | 'error'>('loading');
  const [message, setMessage] = useState('');

  useEffect(() => {
    let active = true;

    if (!token) {
      setStatus('error');
      setMessage('Link de verificação inválido.');
      return;
    }

    verifyEmailToken(token)
      .then(() => {
        if (active) setStatus('success');
      })
      .catch((err) => {
        if (!active) return;
        setStatus('error');
        setMessage(
          err instanceof ApiError ? err.message : 'Não foi possível verificar o e-mail.',
        );
      });

    return () => {
      active = false;
    };
  }, [token]);

  if (status === 'loading') {
    return (
      <ActionShell
        title="Verificando seu e-mail."
        description="Só um instante enquanto confirmamos o link."
      >
        <div role="status" className="flex items-center justify-center gap-2 text-xs text-fog">
          <LoaderCircle className="h-4 w-4 animate-spin text-acid motion-reduce:animate-none" />
          <span>Verificando...</span>
        </div>
      </ActionShell>
    );
  }

  if (status === 'success') {
    return (
      <ActionShell
        title="E-mail confirmado."
        description="Sua conta está verificada e pronta para uso."
      >
        <div className="flex flex-col items-center">
          <CheckCircle2 className="h-10 w-10 text-acid" />
          <button type="button" onClick={onContinue} className="btn btn-primary mt-6">
            {hasSession ? 'Abrir o chat' : 'Ir para o início'}
            <ArrowRight className="btn-arrow h-4 w-4" />
          </button>
        </div>
      </ActionShell>
    );
  }

  return (
    <ActionShell title="Link inválido." description={message}>
      <div className="flex flex-col items-center">
        <AlertCircle className="h-10 w-10 text-red-300" />
        <button type="button" onClick={onContinue} className="btn btn-secondary mt-6">
          Ir para o início
        </button>
      </div>
    </ActionShell>
  );
}

export function ResetPasswordPage({
  token,
  onDone,
}: {
  token: string;
  onDone: () => void;
}) {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);

    if (!token) {
      setError('Link de redefinição inválido.');
      return;
    }
    if (password.length < 6) {
      setError('A senha precisa ter pelo menos 6 caracteres.');
      return;
    }
    if (password !== confirm) {
      setError('As senhas não conferem.');
      return;
    }

    setLoading(true);
    try {
      await resetPasswordWithToken(token, password);
      setDone(true);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Não foi possível redefinir a senha.',
      );
    } finally {
      setLoading(false);
    }
  }

  if (done) {
    return (
      <ActionShell
        title="Senha redefinida."
        description="Sua senha foi atualizada. Entre novamente com a nova senha."
      >
        <div className="flex flex-col items-center">
          <CheckCircle2 className="h-10 w-10 text-acid" />
          <button type="button" onClick={onDone} className="btn btn-primary mt-6">
            Entrar na conta
            <ArrowRight className="btn-arrow h-4 w-4" />
          </button>
        </div>
      </ActionShell>
    );
  }

  return (
    <ActionShell
      title="Nova senha."
      description="Escolha uma senha com pelo menos 6 caracteres para acessar sua conta."
    >
      <form onSubmit={handleSubmit} className="space-y-4 text-left">
        {error && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-2xl border border-red-500/20 bg-red-500/[0.07] px-4 py-3 text-xs leading-relaxed text-red-200"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div>
          <label htmlFor="reset-password" className="field-label">
            Nova senha
          </label>
          <div className="relative">
            <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-dim" />
            <input
              id="reset-password"
              type="password"
              required
              minLength={6}
              autoComplete="new-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="Mínimo 6 caracteres"
              className="field pl-10"
            />
          </div>
        </div>

        <div>
          <label htmlFor="reset-password-confirm" className="field-label">
            Confirmar senha
          </label>
          <div className="relative">
            <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-dim" />
            <input
              id="reset-password-confirm"
              type="password"
              required
              minLength={6}
              autoComplete="new-password"
              value={confirm}
              onChange={(event) => setConfirm(event.target.value)}
              placeholder="Repita a nova senha"
              className="field pl-10"
            />
          </div>
        </div>

        <button type="submit" disabled={loading} className="btn btn-primary w-full">
          {loading && <LoaderCircle className="h-4 w-4 animate-spin motion-reduce:animate-none" />}
          <span>{loading ? 'Salvando...' : 'Redefinir senha'}</span>
          {!loading && <ArrowRight className="btn-arrow h-4 w-4" />}
        </button>
      </form>
    </ActionShell>
  );
}
