import crypto from 'node:crypto';
import QRCode from 'qrcode';
import type {
  MessageLog as PrismaMessageLog,
  PixTransaction as PrismaPixTransaction,
  SystemConfig as PrismaSystemConfig,
  User as PrismaUser,
} from '@prisma/client';
import { Prisma } from '@prisma/client';
import {
  DEFAULT_MODELS,
  DEFAULT_SYSTEM_PROMPT,
  PLANS,
  hasPlanAccess,
  type AdminOverviewStats,
  type GlobalSettingsPublic,
  type ModelDefinition,
  type PixCheckoutResponse,
  type PixStatus,
  type PlanTier,
  type Role,
  type UserProfile,
  type UserStatus,
} from '../src/shared/catalog.ts';
import { prisma } from './db.ts';

export interface StoredUser {
  id: string;
  email: string;
  name: string;
  passwordHash: string;
  role: Role;
  status: UserStatus;
  plan: PlanTier;
  messageCredits: number;
  monthlyLimit: number;
  ergoUsedThisMonth: number;
  emailVerified: boolean;
  passwordChangedAt: string | null;
  createdAt: string;
}

export interface StoredMessageLog {
  id: string;
  userId: string;
  modelId: string;
  executedModelId: string;
  fallbackUsed: boolean;
  promptTokens: number;
  completionTokens: number;
  estimatedCostUsd: number;
  ghostMode: boolean;
  createdAt: string;
}

export interface StoredPixTransaction {
  id: string;
  externalId: string;
  userId: string;
  userEmail: string;
  plan: PlanTier;
  amountCents: number;
  creditsGranted: number;
  status: PixStatus;
  qrCodePayload: string;
  qrCodeDataUrl: string;
  expiresAt: string;
  paidAt: string | null;
  createdAt: string;
}

const SYSTEM_CONFIG_ID = 'global';

// ============================================================
// Serialização por usuário: evita race conditions dentro do processo
// (complementa a transação atômica do PostgreSQL)
// ============================================================
const userLocks = new Map<string, Promise<unknown>>();

export async function runUserTransaction<T>(
  userId: string,
  operation: () => Promise<T> | T,
): Promise<T> {
  const prev = userLocks.get(userId) ?? Promise.resolve();
  let release!: () => void;
  const nextLock = new Promise<void>((resolve) => {
    release = resolve;
  });
  const tail = prev.then(() => nextLock);
  userLocks.set(userId, tail);

  await prev;
  try {
    return await operation();
  } finally {
    release();
    if (userLocks.get(userId) === tail) {
      userLocks.delete(userId);
    }
  }
}

// ============================================================
// Rate Limiting por usuário (máximo 15 requisições por minuto)
// ============================================================
const RATE_LIMIT_MAX_REQUESTS = 15;
const RATE_LIMIT_WINDOW_MS = 60_000;
const rateLimitBuckets = new Map<string, number[]>();

export function checkRateLimit(userId: string): {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
} {
  const now = Date.now();
  const windowStart = now - RATE_LIMIT_WINDOW_MS;
  const timestamps = (rateLimitBuckets.get(userId) ?? []).filter((t) => t > windowStart);

  if (timestamps.length >= RATE_LIMIT_MAX_REQUESTS) {
    const oldestInWindow = timestamps[0] ?? now;
    const retryAfterSeconds = Math.max(1, Math.ceil((oldestInWindow + RATE_LIMIT_WINDOW_MS - now) / 1000));
    rateLimitBuckets.set(userId, timestamps);
    return { allowed: false, remaining: 0, retryAfterSeconds };
  }

  timestamps.push(now);
  rateLimitBuckets.set(userId, timestamps);
  return {
    allowed: true,
    remaining: Math.max(0, RATE_LIMIT_MAX_REQUESTS - timestamps.length),
    retryAfterSeconds: 0,
  };
}

// Rate limit genérico por escopo (ex.: login/registro por IP, recuperação por e-mail)
const scopedRateBuckets = new Map<string, number[]>();

export function checkScopedRateLimit(
  bucketKey: string,
  limit: number,
  windowMs: number,
): { allowed: boolean; retryAfterSeconds: number } {
  const now = Date.now();
  const windowStart = now - windowMs;
  const timestamps = (scopedRateBuckets.get(bucketKey) ?? []).filter((t) => t > windowStart);

  if (timestamps.length >= limit) {
    const oldest = timestamps[0] ?? now;
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    scopedRateBuckets.set(bucketKey, timestamps);
    return { allowed: false, retryAfterSeconds };
  }

  timestamps.push(now);
  scopedRateBuckets.set(bucketKey, timestamps);
  return { allowed: true, retryAfterSeconds: 0 };
}

// ============================================================
// Tokens de verificação de e-mail e redefinição de senha
// ============================================================
export function generateAuthToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function hashAuthToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export async function setEmailVerificationToken(
  userId: string,
  tokenHash: string,
  expiresAt: Date,
): Promise<void> {
  await prisma.user.update({
    where: { id: userId },
    data: { verificationTokenHash: tokenHash, verificationExpiresAt: expiresAt },
  });
}

export async function verifyEmailByTokenHash(tokenHash: string): Promise<UserProfile | null> {
  const user = await prisma.user.findFirst({ where: { verificationTokenHash: tokenHash } });
  if (!user) return null;
  if (!user.verificationExpiresAt || user.verificationExpiresAt.getTime() < Date.now()) {
    return null;
  }
  const updated = await prisma.user.update({
    where: { id: user.id },
    data: {
      emailVerified: true,
      verificationTokenHash: null,
      verificationExpiresAt: null,
    },
  });
  return toUserProfile(toStoredUser(updated));
}

export async function setPasswordResetToken(
  userId: string,
  tokenHash: string,
  expiresAt: Date,
): Promise<void> {
  await prisma.user.update({
    where: { id: userId },
    data: { passwordResetTokenHash: tokenHash, passwordResetExpiresAt: expiresAt },
  });
}

export async function resetPasswordByTokenHash(
  tokenHash: string,
  passwordHash: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const user = await prisma.user.findFirst({ where: { passwordResetTokenHash: tokenHash } });
  if (!user || !user.passwordResetExpiresAt || user.passwordResetExpiresAt.getTime() < Date.now()) {
    return { ok: false, error: 'Link de redefinição inválido ou expirado. Solicite um novo.' };
  }
  await prisma.user.update({
    where: { id: user.id },
    data: {
      passwordHash,
      passwordChangedAt: new Date(),
      passwordResetTokenHash: null,
      passwordResetExpiresAt: null,
    },
  });
  return { ok: true };
}

// ============================================================
// Mapeadores Prisma → tipos da aplicação
// ============================================================
function toStoredUser(row: PrismaUser): StoredUser {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    passwordHash: row.passwordHash,
    role: row.role as Role,
    status: row.status as UserStatus,
    plan: row.plan as PlanTier,
    messageCredits: row.messageCredits,
    monthlyLimit: row.monthlyLimit,
    ergoUsedThisMonth: row.ergoUsedThisMonth,
    emailVerified: row.emailVerified,
    passwordChangedAt: row.passwordChangedAt ? row.passwordChangedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

function toStoredPixTransaction(
  row: PrismaPixTransaction,
  userEmail: string,
): StoredPixTransaction {
  return {
    id: row.id,
    externalId: row.externalId ?? '',
    userId: row.userId,
    userEmail,
    plan: row.plan as PlanTier,
    amountCents: row.amountCents,
    creditsGranted: row.creditsGranted,
    status: row.status as PixStatus,
    qrCodePayload: row.qrCodePayload,
    qrCodeDataUrl: row.qrCodeDataUrl,
    expiresAt: row.expiresAt.toISOString(),
    paidAt: row.paidAt ? row.paidAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

function toStoredMessageLog(row: PrismaMessageLog): StoredMessageLog {
  return {
    id: row.id,
    userId: row.userId,
    modelId: row.modelId,
    executedModelId: row.executedModelId,
    fallbackUsed: row.fallbackUsed,
    promptTokens: row.promptTokens,
    completionTokens: row.completionTokens,
    estimatedCostUsd: Number(row.estimatedCostUsd),
    ghostMode: row.ghostMode,
    createdAt: row.createdAt.toISOString(),
  };
}

// ============================================================
// Configuração do sistema (system prompt, modelos, API key, câmbio)
// ============================================================
async function getOrCreateSystemConfig(): Promise<PrismaSystemConfig> {
  const existing = await prisma.systemConfig.findUnique({ where: { id: SYSTEM_CONFIG_ID } });
  if (existing) return existing;

  return prisma.systemConfig.create({
    data: {
      id: SYSTEM_CONFIG_ID,
      aimlApiKeyOverride: null,
      contextWindowSize: 12,
      systemPrompt: DEFAULT_SYSTEM_PROMPT,
      modelsConfigJson: DEFAULT_MODELS as unknown as Prisma.InputJsonValue,
      usdToBrlRate: 5.8,
    },
  });
}

function parseModelsConfig(json: Prisma.JsonValue): ModelDefinition[] {
  const raw = Array.isArray(json) ? json : [];
  const byId = new Map<string, Partial<ModelDefinition>>();

  for (const entry of raw) {
    if (entry && typeof entry === 'object' && typeof (entry as { id?: unknown }).id === 'string') {
      const model = entry as Partial<ModelDefinition>;
      byId.set(model.id as string, model);
    }
  }

  return DEFAULT_MODELS.map((fallback) => ({
    ...fallback,
    ...(byId.get(fallback.id) ?? {}),
  }));
}

// ============================================================
// Funções de Acesso & Mutação
// ============================================================
export function toUserProfile(user: StoredUser): UserProfile {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    status: user.status,
    plan: user.plan,
    messageCredits: user.messageCredits,
    monthlyLimit: user.monthlyLimit,
    ergoUsedThisMonth: user.ergoUsedThisMonth,
    emailVerified: user.emailVerified,
    createdAt: user.createdAt,
  };
}

export async function getUserById(id: string): Promise<StoredUser | undefined> {
  const row = await prisma.user.findUnique({ where: { id } });
  return row ? toStoredUser(row) : undefined;
}

export async function getUserByEmail(email: string): Promise<StoredUser | undefined> {
  const normalized = email.trim().toLowerCase();
  const row = await prisma.user.findUnique({ where: { email: normalized } });
  return row ? toStoredUser(row) : undefined;
}

export async function createUser(input: {
  email: string;
  name: string;
  passwordHash: string;
  role?: Role;
}): Promise<StoredUser> {
  const id = `usr_${crypto.randomBytes(6).toString('hex')}`;
  const freePlan = PLANS.find((p) => p.id === 'FREE')!;
  const row = await prisma.user.create({
    data: {
      id,
      email: input.email.trim().toLowerCase(),
      name: input.name.trim(),
      passwordHash: input.passwordHash,
      role: input.role ?? 'USER',
      status: 'ACTIVE',
      plan: 'FREE',
      messageCredits: freePlan.monthlyMessages,
      monthlyLimit: freePlan.monthlyMessages,
      ergoUsedThisMonth: 0,
    },
  });
  return toStoredUser(row);
}

export async function listModels(): Promise<ModelDefinition[]> {
  const config = await getOrCreateSystemConfig();
  return parseModelsConfig(config.modelsConfigJson).map((m) => ({ ...m }));
}

export async function getModelById(modelId: string): Promise<ModelDefinition | undefined> {
  const models = await listModels();
  return models.find((m) => m.id === modelId);
}

export async function updateModelConfig(
  modelId: string,
  patch: Partial<Pick<ModelDefinition, 'enabled' | 'minPlan' | 'fallbackModelId'>>,
): Promise<ModelDefinition | null> {
  const config = await getOrCreateSystemConfig();
  const models = parseModelsConfig(config.modelsConfigJson);
  const target = models.find((m) => m.id === modelId);
  if (!target) return null;

  if (typeof patch.enabled === 'boolean') {
    target.enabled = patch.enabled;
  }
  if (patch.minPlan && ['FREE', 'STARTER', 'PRO', 'VIP'].includes(patch.minPlan)) {
    target.minPlan = patch.minPlan;
  }
  if (patch.fallbackModelId !== undefined) {
    if (patch.fallbackModelId === null || patch.fallbackModelId === '') {
      target.fallbackModelId = null;
    } else if (
      patch.fallbackModelId !== target.id &&
      models.some((m) => m.id === patch.fallbackModelId)
    ) {
      target.fallbackModelId = patch.fallbackModelId;
    }
  }

  await prisma.systemConfig.update({
    where: { id: SYSTEM_CONFIG_ID },
    data: { modelsConfigJson: models as unknown as Prisma.InputJsonValue },
  });

  return { ...target };
}

export async function getActiveAimlApiKey(): Promise<string | null> {
  const config = await getOrCreateSystemConfig();
  const override = config.aimlApiKeyOverride?.trim();
  if (override) return override;
  const envKey = process.env['AIMLAPI_KEY']?.trim();
  return envKey && envKey.length > 0 ? envKey : null;
}

function maskKey(key: string): string {
  if (key.length <= 8) return '••••••••';
  return `${key.slice(0, 4)}••••${key.slice(-4)}`;
}

export async function getPublicGlobalSettings(): Promise<GlobalSettingsPublic> {
  const config = await getOrCreateSystemConfig();
  const override = config.aimlApiKeyOverride?.trim() || null;
  const envKey = process.env['AIMLAPI_KEY']?.trim() || null;
  const effective = override ?? envKey;

  return {
    hasApiKey: Boolean(effective),
    apiKeyPreview: effective ? maskKey(effective) : null,
    envFallbackActive: !override && Boolean(envKey),
    contextWindowSize: config.contextWindowSize,
    systemPrompt: config.systemPrompt,
    usdToBrlRate: Number(config.usdToBrlRate),
  };
}

export async function updateGlobalSettings(patch: {
  aimlApiKey?: string | null;
  contextWindowSize?: number;
  systemPrompt?: string;
  usdToBrlRate?: number;
}): Promise<GlobalSettingsPublic> {
  const config = await getOrCreateSystemConfig();
  const data: Prisma.SystemConfigUpdateInput = {};

  if (patch.aimlApiKey !== undefined) {
    data.aimlApiKeyOverride =
      patch.aimlApiKey === null || patch.aimlApiKey.trim() === ''
        ? null
        : patch.aimlApiKey.trim();
  }
  if (typeof patch.contextWindowSize === 'number' && Number.isFinite(patch.contextWindowSize)) {
    data.contextWindowSize = Math.min(40, Math.max(2, Math.round(patch.contextWindowSize)));
  }
  if (typeof patch.systemPrompt === 'string' && patch.systemPrompt.trim().length > 0) {
    data.systemPrompt = patch.systemPrompt.trim().slice(0, 4000);
  }
  if (typeof patch.usdToBrlRate === 'number' && patch.usdToBrlRate > 1 && patch.usdToBrlRate < 20) {
    data.usdToBrlRate = Number(patch.usdToBrlRate.toFixed(2));
  }

  if (Object.keys(data).length > 0) {
    await prisma.systemConfig.update({ where: { id: config.id }, data });
  }

  return getPublicGlobalSettings();
}

// ============================================================
// Transação Atômica de Validação & Débito de Crédito para /api/chat
// ============================================================
export async function reserveChatCredit(
  userId: string,
  modelId: string,
): Promise<
  | { ok: true; user: UserProfile; model: ModelDefinition }
  | { ok: false; status: number; error: string; code: string }
> {
  const model = await getModelById(modelId);

  return runUserTransaction(userId, () =>
    prisma.$transaction(async (tx) => {
      const user = await tx.user.findUnique({ where: { id: userId } });
      if (!user) {
        return { ok: false as const, status: 401, error: 'Usuário não encontrado.', code: 'USER_NOT_FOUND' };
      }
      if (user.status === 'BANNED') {
        return { ok: false as const, status: 403, error: 'Conta suspensa.', code: 'USER_BANNED' };
      }

      if (!model || !model.enabled) {
        return {
          ok: false as const,
          status: 400,
          error: 'Este modelo está temporariamente indisponível.',
          code: 'MODEL_DISABLED',
        };
      }

      if (!hasPlanAccess(user.plan as PlanTier, model.minPlan)) {
        return {
          ok: false as const,
          status: 403,
          error: `O modo ${model.label} exige o plano ${model.minPlan} ou superior.`,
          code: 'PLAN_UPGRADE_REQUIRED',
        };
      }

      if (user.messageCredits <= 0) {
        return {
          ok: false as const,
          status: 402,
          error: 'Você atingiu o limite de mensagens. Recarregue ou faça upgrade via Pix.',
          code: 'INSUFFICIENT_CREDITS',
        };
      }

      const isErgo = model.id === 'aimlapi/ergo-1.0-uncensored' && Boolean(model.monthlyCapForVip);
      if (isErgo && model.monthlyCapForVip) {
        if (user.ergoUsedThisMonth >= model.monthlyCapForVip) {
          return {
            ok: false as const,
            status: 402,
            error: `Você atingiu a cota mensal de ${model.monthlyCapForVip} mensagens no Ergo 1.0. Utilize DeepSeek V4.1 Flash ou outro modelo disponível.`,
            code: 'ERGO_QUOTA_EXCEEDED',
          };
        }
      }

      const updated = await tx.user.update({
        where: { id: userId },
        data: {
          messageCredits: { decrement: 1 },
          ...(isErgo ? { ergoUsedThisMonth: { increment: 1 } } : {}),
        },
      });

      return {
        ok: true as const,
        user: toUserProfile(toStoredUser(updated)),
        model: { ...model },
      };
    }),
  );
}

export async function refundChatCredit(userId: string, modelId: string): Promise<void> {
  await runUserTransaction(userId, () =>
    prisma.$transaction(async (tx) => {
      const user = await tx.user.findUnique({ where: { id: userId } });
      if (!user) return;

      const refundErgo =
        modelId === 'aimlapi/ergo-1.0-uncensored' && user.ergoUsedThisMonth > 0;

      await tx.user.update({
        where: { id: userId },
        data: {
          messageCredits: { increment: 1 },
          ...(refundErgo ? { ergoUsedThisMonth: { decrement: 1 } } : {}),
        },
      });
    }),
  );
}

export async function recordMessageLog(
  entry: Omit<StoredMessageLog, 'id' | 'createdAt'>,
): Promise<StoredMessageLog> {
  const row = await prisma.messageLog.create({
    data: {
      userId: entry.userId,
      modelId: entry.modelId,
      executedModelId: entry.executedModelId,
      fallbackUsed: entry.fallbackUsed,
      promptTokens: entry.promptTokens,
      completionTokens: entry.completionTokens,
      estimatedCostUsd: entry.estimatedCostUsd,
      ghostMode: entry.ghostMode,
    },
  });
  return toStoredMessageLog(row);
}

// ============================================================
// Checkout Pix & Webhook Idempotente
// ============================================================
export async function createPixCheckout(
  userId: string,
  planId: PlanTier,
): Promise<PixCheckoutResponse | null> {
  const user = await getUserById(userId);
  const plan = PLANS.find((p) => p.id === planId);
  if (!user || !plan || plan.priceCents <= 0) return null;

  const txId = `pix_${crypto.randomBytes(8).toString('hex')}`;
  const externalId = `mp_${crypto.randomBytes(8).toString('hex')}`;
  const qrCodePayload = buildBrCodePixPayload(plan.priceCents, txId);
  const qrCodeDataUrl = await QRCode.toDataURL(qrCodePayload, {
    width: 240,
    margin: 2,
    color: {
      dark: '#0f1115',
      light: '#ffffff',
    },
  });

  const now = new Date();
  const expiresAt = new Date(now.getTime() + 30 * 60_000);

  const row = await prisma.pixTransaction.create({
    data: {
      id: txId,
      externalId,
      userId: user.id,
      plan: plan.id,
      amountCents: plan.priceCents,
      creditsGranted: plan.monthlyMessages,
      status: 'PENDING',
      qrCodePayload,
      qrCodeDataUrl,
      expiresAt,
    },
  });

  return {
    transactionId: row.id,
    plan: row.plan as PlanTier,
    planName: plan.name,
    amountCents: row.amountCents,
    creditsGranted: row.creditsGranted,
    status: row.status as PixStatus,
    qrCodePayload: row.qrCodePayload,
    qrCodeDataUrl: row.qrCodeDataUrl,
    expiresAt: row.expiresAt.toISOString(),
  };
}

export async function getPixTransaction(txId: string): Promise<StoredPixTransaction | undefined> {
  const row = await prisma.pixTransaction.findUnique({
    where: { id: txId },
    include: { user: { select: { email: true } } },
  });
  return row ? toStoredPixTransaction(row, row.user.email) : undefined;
}

export async function approvePixTransaction(
  txIdOrExternalId: string,
): Promise<
  | { ok: true; transaction: StoredPixTransaction; user: UserProfile; alreadyApproved: boolean }
  | { ok: false; error: string }
> {
  const initial = await prisma.pixTransaction.findFirst({
    where: { OR: [{ id: txIdOrExternalId }, { externalId: txIdOrExternalId }] },
    select: { id: true, userId: true },
  });
  if (!initial) {
    return { ok: false, error: 'Transação Pix não encontrada.' };
  }

  return runUserTransaction(initial.userId, () =>
    prisma.$transaction(async (tx) => {
      const target = await tx.pixTransaction.findUnique({
        where: { id: initial.id },
        include: { user: true },
      });
      if (!target) {
        return { ok: false as const, error: 'Transação Pix não encontrada.' };
      }

      if (target.status === 'APPROVED') {
        return {
          ok: true as const,
          transaction: toStoredPixTransaction(target, target.user.email),
          user: toUserProfile(toStoredUser(target.user)),
          alreadyApproved: true,
        };
      }

      const planDef = PLANS.find((p) => p.id === target.plan);
      if (!planDef) {
        return { ok: false as const, error: 'Plano inválido na transação.' };
      }

      const paidAt = new Date();
      const userRow = await tx.user.update({
        where: { id: target.userId },
        data: {
          plan: planDef.id,
          monthlyLimit: planDef.monthlyMessages,
          messageCredits: { increment: planDef.monthlyMessages },
          ...(planDef.id === 'VIP' ? { ergoUsedThisMonth: 0 } : {}),
        },
      });
      const updatedTx = await tx.pixTransaction.update({
        where: { id: target.id },
        data: { status: 'APPROVED', paidAt },
      });

      return {
        ok: true as const,
        transaction: toStoredPixTransaction(updatedTx, target.user.email),
        user: toUserProfile(toStoredUser(userRow)),
        alreadyApproved: false,
      };
    }),
  );
}

// ============================================================
// Consultas & Ações Administrativas
// ============================================================
export async function getAdminOverviewStats(): Promise<AdminOverviewStats> {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const thirtyDaysAgo = new Date(Date.now() - 30 * 86_400_000);

  const [totalUsers, planGroups, activePaidGroups, logsToday, logsMonth, recentRows, settings] =
    await Promise.all([
      prisma.user.count(),
      prisma.user.groupBy({ by: ['plan'], _count: { _all: true } }),
      prisma.user.groupBy({
        by: ['plan'],
        where: { status: 'ACTIVE', plan: { not: 'FREE' }, role: { not: 'ADMIN' } },
        _count: { _all: true },
      }),
      prisma.messageLog.count({ where: { createdAt: { gte: startOfToday } } }),
      prisma.messageLog.aggregate({
        where: { createdAt: { gte: thirtyDaysAgo } },
        _count: { _all: true },
        _sum: { estimatedCostUsd: true },
      }),
      prisma.pixTransaction.findMany({
        orderBy: { createdAt: 'desc' },
        take: 8,
        include: { user: { select: { email: true } } },
      }),
      getPublicGlobalSettings(),
    ]);

  const planBreakdown: Record<PlanTier, number> = {
    FREE: 0,
    STARTER: 0,
    PRO: 0,
    VIP: 0,
  };
  for (const group of planGroups) {
    planBreakdown[group.plan as PlanTier] = group._count._all;
  }

  let activeSubscribers = 0;
  let monthlyRevenueCents = 0;
  for (const group of activePaidGroups) {
    activeSubscribers += group._count._all;
    const planDef = PLANS.find((p) => p.id === group.plan);
    if (planDef) {
      monthlyRevenueCents += planDef.priceCents * group._count._all;
    }
  }

  const messagesToday = logsToday;
  const messagesThisMonth = logsMonth._count._all;
  const estimatedApiCostUsd = Number(logsMonth._sum.estimatedCostUsd ?? 0);

  const monthlyRevenueBrl = monthlyRevenueCents / 100;
  const estimatedApiCostBrl = estimatedApiCostUsd * settings.usdToBrlRate;
  const netProfitBrl = Math.max(0, monthlyRevenueBrl - estimatedApiCostBrl);
  const netProfitMarginPct =
    monthlyRevenueBrl > 0 ? Number(((netProfitBrl / monthlyRevenueBrl) * 100).toFixed(1)) : 0;

  const recentPixTransactions = recentRows.map((row) => ({
    id: row.id,
    userEmail: row.user.email,
    plan: row.plan as PlanTier,
    amountCents: row.amountCents,
    status: row.status as PixStatus,
    createdAt: row.createdAt.toISOString(),
    paidAt: row.paidAt ? row.paidAt.toISOString() : null,
  }));

  return {
    monthlyRevenueBrl,
    activeSubscribers,
    totalUsers,
    messagesToday,
    messagesThisMonth,
    estimatedApiCostUsd: Number(estimatedApiCostUsd.toFixed(2)),
    estimatedApiCostBrl: Number(estimatedApiCostBrl.toFixed(2)),
    netProfitBrl: Number(netProfitBrl.toFixed(2)),
    netProfitMarginPct,
    usdToBrlRate: settings.usdToBrlRate,
    planBreakdown,
    recentPixTransactions,
  };
}

export async function listUsersPaginated(params: {
  search?: string;
  page?: number;
  pageSize?: number;
}): Promise<{
  users: UserProfile[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}> {
  const query = (params.search ?? '').trim();
  const pageSize = Math.min(50, Math.max(1, params.pageSize ?? 6));
  const where: Prisma.UserWhereInput | undefined = query
    ? {
        OR: [
          { email: { contains: query, mode: 'insensitive' } },
          { name: { contains: query, mode: 'insensitive' } },
        ],
      }
    : undefined;

  const total = await prisma.user.count({ where });
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(totalPages, Math.max(1, params.page ?? 1));
  const start = (page - 1) * pageSize;

  const rows = await prisma.user.findMany({
    where,
    orderBy: { createdAt: 'desc' },
    skip: start,
    take: pageSize,
  });

  return {
    users: rows.map((row) => toUserProfile(toStoredUser(row))),
    total,
    page,
    pageSize,
    totalPages,
  };
}

export async function adminUpdateUser(
  userId: string,
  patch: {
    addCredits?: number;
    plan?: PlanTier;
    status?: UserStatus;
  },
): Promise<UserProfile | null> {
  return runUserTransaction(userId, () =>
    prisma.$transaction(async (tx) => {
      const user = await tx.user.findUnique({ where: { id: userId } });
      if (!user) return null;

      let messageCredits = user.messageCredits;
      let monthlyLimit = user.monthlyLimit;
      let plan = user.plan as PlanTier;
      let status = user.status as UserStatus;

      if (typeof patch.addCredits === 'number' && Number.isFinite(patch.addCredits)) {
        const delta = Math.round(patch.addCredits);
        messageCredits = Math.max(0, messageCredits + delta);
      }

      if (patch.plan && ['FREE', 'STARTER', 'PRO', 'VIP'].includes(patch.plan)) {
        const planDef = PLANS.find((p) => p.id === patch.plan)!;
        plan = planDef.id;
        monthlyLimit = planDef.monthlyMessages;
        if (messageCredits < planDef.monthlyMessages && patch.plan !== 'FREE') {
          messageCredits = planDef.monthlyMessages;
        }
      }

      if (patch.status && ['ACTIVE', 'BANNED'].includes(patch.status)) {
        status = patch.status;
      }

      const updated = await tx.user.update({
        where: { id: userId },
        data: { messageCredits, monthlyLimit, plan, status },
      });

      return toUserProfile(toStoredUser(updated));
    }),
  );
}

// ============================================================
// Gerador de EMV BR Code Pix com CRC16-CCITT válido
// ============================================================
function tlv(id: string, value: string): string {
  const len = value.length.toString().padStart(2, '0');
  return `${id}${len}${value}`;
}

function crc16Ccitt(payload: string): string {
  let crc = 0xffff;
  for (let i = 0; i < payload.length; i++) {
    crc ^= payload.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

export function buildBrCodePixPayload(amountCents: number, txRef: string): string {
  const pixKey = process.env['PIX_RECEIVER_KEY'] || 'pix@livreai.com.br';
  const merchantName = (process.env['PIX_RECEIVER_NAME'] || 'LIVREAI TECNOLOGIA').slice(0, 25);
  const merchantCity = (process.env['PIX_RECEIVER_CITY'] || 'SAO PAULO').slice(0, 15);
  const amountStr = (amountCents / 100).toFixed(2);
  const cleanRef = txRef.replace(/[^A-Za-z0-9]/g, '').slice(0, 20) || 'LIVREAIPIX';

  const merchantAccountInfo = tlv('00', 'br.gov.bcb.pix') + tlv('01', pixKey);
  const additionalData = tlv('05', cleanRef);

  const withoutCrc =
    tlv('00', '01') +
    tlv('26', merchantAccountInfo) +
    tlv('52', '0000') +
    tlv('53', '986') +
    tlv('54', amountStr) +
    tlv('58', 'BR') +
    tlv('59', merchantName) +
    tlv('60', merchantCity) +
    tlv('62', additionalData) +
    '6304';

  return `${withoutCrc}${crc16Ccitt(withoutCrc)}`;
}
