import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  LoaderCircle,
  QrCode,
  X,
} from 'lucide-react';
import {
  PLAN_RANK,
  formatBrlFromCents,
  type PixCheckoutResponse,
  type PlanDefinition,
  type PlanTier,
  type UserProfile,
} from '../shared/catalog';
import {
  ApiError,
  checkPixOrderStatus,
  createPixOrder,
} from '../lib/api';
import { Modal } from './ui/Modal';

interface PixCheckoutModalProps {
  open: boolean;
  initialPlan: PlanTier;
  plans: PlanDefinition[];
  currentPlan?: PlanTier | null;
  onClose: () => void;
  onPaymentApproved: (updatedUser: UserProfile) => void;
}

function resolveDefaultPlan(initial: PlanTier, current?: PlanTier | null): PlanTier {
  const base: PlanTier = initial === 'FREE' ? 'PRO' : initial;
  if (current && PLAN_RANK[current] > PLAN_RANK[base]) return current;
  return base;
}

export function PixCheckoutModal({
  open,
  initialPlan,
  plans,
  currentPlan = null,
  onClose,
  onPaymentApproved,
}: PixCheckoutModalProps) {
  const paidPlans = plans.filter((plan) => plan.priceCents > 0);
  const defaultPlan = resolveDefaultPlan(initialPlan, currentPlan);

  const [manualPlan, setManualPlan] = useState<PlanTier | null>(null);
  const [checkout, setCheckout] = useState<PixCheckoutResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [approved, setApproved] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [now, setNow] = useState(() => Date.now());

  const onPaymentApprovedRef = useRef(onPaymentApproved);
  onPaymentApprovedRef.current = onPaymentApproved;

  const selectedPlan = manualPlan ?? defaultPlan;

  const expiresAtMs = checkout ? new Date(checkout.expiresAt).getTime() : null;
  const remainingSeconds =
    expiresAtMs !== null ? Math.max(0, Math.ceil((expiresAtMs - now) / 1000)) : 0;
  const expired = Boolean(checkout && !approved && expiresAtMs !== null && now >= expiresAtMs);
  const countdown = `${String(Math.floor(remainingSeconds / 60)).padStart(2, '0')}:${String(
    remainingSeconds % 60,
  ).padStart(2, '0')}`;

  // Reset on close so the next opening reflects the plan that was requested.
  useEffect(() => {
    if (open) return;
    setManualPlan(null);
    setApproved(false);
    setCheckout(null);
    setError(null);
    setLoading(false);
    setCopied(false);
    setAttempt(0);
  }, [open]);

  useEffect(() => {
    if (!open || approved) return;
    let cancelled = false;

    setLoading(true);
    setError(null);
    setCheckout(null);

    createPixOrder(selectedPlan)
      .then((response) => {
        if (!cancelled) setCheckout(response);
      })
      .catch((requestError) => {
        if (!cancelled) {
          setError(
            requestError instanceof ApiError
              ? requestError.message
              : 'Não foi possível gerar o QR Code Pix.',
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, selectedPlan, approved, attempt]);

  useEffect(() => {
    if (!open || !checkout || approved) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [open, checkout, approved]);

  // Em produção o pagamento é confirmado pelo webhook do Mercado Pago; consultamos o
  // status periodicamente para liberar o plano sem o usuário precisar recarregar a página.
  useEffect(() => {
    if (!open || !checkout || approved || expired) return;
    if (checkout.status !== 'PENDING') return;

    const transactionId = checkout.transactionId;
    let cancelled = false;

    async function pollStatus() {
      try {
        const result = await checkPixOrderStatus(transactionId);
        if (cancelled) return;
        if (result.status === 'APPROVED') {
          setApproved(true);
          onPaymentApprovedRef.current(result.user);
        } else if (result.status === 'EXPIRED' || result.status === 'FAILED') {
          setCheckout((prev) =>
            prev ? { ...prev, status: result.status as PixCheckoutResponse['status'] } : prev,
          );
          setError(
            result.status === 'EXPIRED'
              ? 'Este Pix expirou. Gere um novo código para ativar o plano.'
              : 'O pagamento não foi concluído. Gere um novo Pix para tentar novamente.',
          );
        }
      } catch {
        // Falhas transitórias de rede são ignoradas; a próxima consulta tenta novamente.
      }
    }

    const timer = window.setInterval(pollStatus, 4000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [open, checkout, approved, expired]);

  async function handleCopyPix() {
    if (!checkout) return;
    try {
      await navigator.clipboard.writeText(checkout.qrCodePayload);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // The field remains selectable if the clipboard API is blocked.
    }
  }

  function handleRetry() {
    setError(null);
    setAttempt((value) => value + 1);
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      labelledBy="pix-modal-title"
      panelClassName="max-w-[540px]"
    >
      <div className="px-6 pt-7 sm:px-8 sm:pt-8">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="eyebrow">Checkout LivreAI</p>
            <h2
              id="pix-modal-title"
              className="mt-3 font-display text-[2.35rem] leading-[0.9] tracking-[-0.03em] text-paper"
            >
              {approved ? 'Créditos liberados.' : 'Ative no Pix.'}
            </h2>
            <p className="mt-3 max-w-[40ch] text-sm leading-relaxed text-fog">
              {approved
                ? 'O pagamento foi confirmado e seu plano já está ativo.'
                : 'Liberação automática assim que o pagamento é confirmado. Sem renovação oculta no cartão.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar checkout Pix"
            className="icon-btn -mr-1 -mt-1 shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {!approved && (
        <div className="mt-7 px-6 sm:px-8">
          <p className="field-label">Escolha o plano</p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {paidPlans.map((plan) => {
              const isSelected = selectedPlan === plan.id;
              const isCurrent = currentPlan === plan.id;
              const isIncluded = Boolean(
                currentPlan &&
                  PLAN_RANK[currentPlan] > PLAN_RANK[plan.id],
              );
              return (
                <button
                  key={plan.id}
                  type="button"
                  disabled={isIncluded}
                  aria-pressed={isSelected}
                  onClick={() => setManualPlan(plan.id)}
                  className={`relative rounded-2xl border p-3 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
                    isSelected
                      ? 'border-acid/60 bg-acid/[0.07]'
                      : 'border-white/10 bg-white/[0.02] hover:border-white/20'
                  }`}
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-paper">{plan.name}</span>
                    <span className="flex h-3.5 w-3.5 items-center justify-center">
                      {isSelected && <Check className="h-3.5 w-3.5 text-acid" />}
                    </span>
                  </span>
                  <span className="mt-1.5 block font-mono text-[0.65rem] text-fog tabular-nums">
                    {plan.priceFormatted}
                  </span>
                  {(isCurrent || isIncluded) && (
                    <span className="mt-1 block font-mono text-[0.56rem] uppercase tracking-[0.12em] text-acid">
                      {isCurrent ? 'Seu plano atual' : 'Incluso no seu plano'}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {error &&
        checkout &&
        !approved &&
        !expired &&
        checkout.status === 'PENDING' && (
        <div
          role="alert"
          className="mx-6 mt-5 flex items-start gap-2.5 rounded-2xl border border-red-500/20 bg-red-500/[0.07] px-4 py-3 text-xs leading-relaxed text-red-200 sm:mx-8"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="px-6 pb-6 pt-6 sm:px-8 sm:pb-8">
        {approved && checkout ? (
          <div role="status" className="flex flex-col items-center py-5 text-center">
            <div className="success-pop flex h-16 w-16 items-center justify-center rounded-full border border-acid/30 bg-acid/10 text-acid">
              <CheckCircle2 className="h-7 w-7" />
            </div>
            <p className="mt-5 text-sm text-fog">Pagamento Pix confirmado</p>
            <p className="mt-1 font-display text-[2.15rem] leading-none tracking-[-0.03em] text-paper">
              {checkout.planName} ativado.
            </p>
            <p className="mt-3 max-w-[34ch] text-sm leading-relaxed text-fog">
              <span className="font-mono text-acid tabular-nums">
                +{checkout.creditsGranted.toLocaleString('pt-BR')} mensagens
              </span>{' '}
              foram creditadas na sua conta.
            </p>
            <button type="button" onClick={onClose} className="btn btn-primary mt-7">
              Continuar
            </button>
          </div>
        ) : loading || (!checkout && !error) ? (
          <div role="status" className="flex flex-col items-center py-10 text-center">
            <div className="flex h-16 w-16 items-center justify-center rounded-full border border-white/10 bg-white/[0.03] text-acid">
              <QrCode className="h-6 w-6" />
            </div>
            <p className="mt-5 flex items-center gap-2 text-sm text-paper">
              <LoaderCircle className="h-4 w-4 animate-spin text-acid motion-reduce:animate-none" />
              Gerando seu Pix...
            </p>
            <p className="mt-2 text-xs text-dim">Isso leva só um instante.</p>
          </div>
        ) : error && !checkout ? (
          <div className="flex flex-col items-center rounded-[22px] border border-red-500/20 bg-red-500/[0.06] px-6 py-9 text-center">
            <AlertCircle className="h-6 w-6 text-red-200" />
            <p className="mt-4 text-sm font-medium text-red-100">
              Não foi possível gerar o Pix.
            </p>
            <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-red-200/80">{error}</p>
            <button type="button" onClick={handleRetry} className="btn btn-secondary btn-sm mt-5">
              Tentar novamente
            </button>
          </div>
        ) : checkout &&
          (expired || checkout.status === 'EXPIRED' || checkout.status === 'FAILED') ? (
          <div className="flex flex-col items-center rounded-[22px] border border-amber-500/20 bg-amber-500/[0.06] px-6 py-9 text-center">
            <AlertCircle className="h-6 w-6 text-amber-200" />
            <p className="mt-4 text-sm font-medium text-amber-100">Este Pix expirou.</p>
            <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-amber-200/80">
              O código tem validade de 30 minutos. Gere um novo código para ativar o plano.
            </p>
            <button type="button" onClick={handleRetry} className="btn btn-secondary btn-sm mt-5">
              Gerar novo Pix
            </button>
          </div>
        ) : checkout ? (
          <>
            <div className="rounded-[24px] border border-white/10 bg-ink-950/45 p-4 sm:p-5">
              <div className="flex flex-col-reverse gap-5 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <p className="eyebrow">Valor exato</p>
                  <p className="mt-2 font-mono text-[2.1rem] font-semibold leading-none text-paper tabular-nums">
                    {formatBrlFromCents(checkout.amountCents)}
                  </p>
                  <p className="mt-3 text-xs font-medium text-acid">
                    Plano {checkout.planName} · +{checkout.creditsGranted.toLocaleString('pt-BR')}{' '}
                    mensagens
                  </p>
                  <p className="mt-2 text-xs text-dim">
                    Expira em{' '}
                    <span className="font-mono text-paper tabular-nums">{countdown}</span>
                  </p>
                  <p className="mt-3 max-w-[30ch] text-xs leading-relaxed text-fog">
                    Abra o aplicativo do seu banco, escaneie o QR Code ou use o código Copia e
                    Cola.
                  </p>
                </div>
                <div className="shrink-0 self-center rounded-2xl bg-white p-2.5 shadow-[0_16px_40px_-24px_rgba(0,0,0,0.9)] sm:self-start">
                  <img
                    src={checkout.qrCodeDataUrl}
                    alt="QR Code Pix para pagamento do plano LivreAI"
                    className="h-36 w-36 object-contain sm:h-40 sm:w-40"
                  />
                </div>
              </div>

              <div className="mt-5 border-t border-white/10 pt-5">
                <label htmlFor="pix-copia-cola" className="field-label">
                  Código Pix Copia e Cola
                </label>
                <div className="flex gap-2">
                  <input
                    id="pix-copia-cola"
                    type="text"
                    readOnly
                    value={checkout.qrCodePayload}
                    onFocus={(event) => event.currentTarget.select()}
                    className="field min-w-0 flex-1 font-mono text-[0.68rem] text-fog"
                  />
                  <button
                    type="button"
                    onClick={handleCopyPix}
                    className="btn btn-secondary btn-sm shrink-0"
                  >
                    {copied ? (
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
                </div>
              </div>
            </div>
          </>
        ) : null}
      </div>
    </Modal>
  );
}
