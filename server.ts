import 'dotenv/config';
import crypto from 'node:crypto';
import path from 'node:path';
import express, { type Request, type Response } from 'express';
import cookieParser from 'cookie-parser';
import { createServer as createViteServer } from 'vite';
import {
  PLANS,
  PROMPT_TEMPLATES,
  type PlanTier,
  type Role,
  type UserStatus,
} from './src/shared/catalog.ts';
import {
  SESSION_COOKIE_NAME,
  buildSessionCookie,
  hashPassword,
  requireAdmin,
  requireAuth,
  signSessionToken,
  verifyPassword,
  type AuthenticatedRequest,
} from './server/auth.ts';
import {
  adminUpdateUser,
  approvePixTransaction,
  checkRateLimit,
  checkScopedRateLimit,
  createPixCheckout,
  createUser,
  generateAuthToken,
  getActiveAimlApiKey,
  getAdminOverviewStats,
  getPixTransaction,
  getPublicGlobalSettings,
  getUserByEmail,
  hashAuthToken,
  listModels,
  listUsersPaginated,
  recordMessageLog,
  refundChatCredit,
  reserveChatCredit,
  resetPasswordByTokenHash,
  setEmailVerificationToken,
  setPasswordResetToken,
  toUserProfile,
  updateGlobalSettings,
  updateModelConfig,
  verifyEmailByTokenHash,
} from './server/store.ts';
import { streamChatCompletion, type IncomingChatMessage } from './server/ai-service.ts';
import { sendPasswordResetEmail, sendVerificationEmail } from './server/email.ts';

const PORT = Number(process.env['PORT'] || 3000);
const isProduction = process.env['NODE_ENV'] === 'production';

const EMAIL_VERIFICATION_TTL_MS = 24 * 60 * 60_000;
const PASSWORD_RESET_TTL_MS = 60 * 60_000;

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  function setSessionCookie(
    res: Response,
    user: { id: string; email: string; role: Role; passwordChangedAt?: string | null },
  ): void {
    const token = signSessionToken(user);
    const cookie = buildSessionCookie(token);
    res.cookie(cookie.name, cookie.value, cookie.options);
  }

  function clearSessionCookie(res: Response): void {
    res.clearCookie(SESSION_COOKIE_NAME, {
      httpOnly: true,
      sameSite: 'lax',
      secure: isProduction,
      path: '/',
    });
  }

  function enforceRateLimit(
    res: Response,
    bucketKey: string,
    limit: number,
    windowMs: number,
  ): boolean {
    const result = checkScopedRateLimit(bucketKey, limit, windowMs);
    if (!result.allowed) {
      res.setHeader('Retry-After', String(result.retryAfterSeconds));
      res.status(429).json({
        error: `Muitas tentativas. Aguarde ${result.retryAfterSeconds}s e tente novamente.`,
      });
      return false;
    }
    return true;
  }

  async function issueVerificationEmail(user: { id: string; email: string; name: string }): Promise<{
    emailSent: boolean;
    devVerificationLink?: string;
  }> {
    const token = generateAuthToken();
    const expiresAt = new Date(Date.now() + EMAIL_VERIFICATION_TTL_MS);
    await setEmailVerificationToken(user.id, hashAuthToken(token), expiresAt);

    try {
      const result = await sendVerificationEmail(user, token);
      return {
        emailSent: result.delivered,
        ...(!isProduction && !result.delivered ? { devVerificationLink: result.link } : {}),
      };
    } catch (err) {
      console.error('[Email] Falha ao enviar verificação:', err);
      return { emailSent: false };
    }
  }

  // ============================================================
  // Saúde & Catálogo Público
  // ============================================================
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, service: 'LivreAI', timestamp: new Date().toISOString() });
  });

  app.get('/api/catalog', async (_req: Request, res: Response) => {
    res.json({
      plans: PLANS,
      models: await listModels(),
      promptTemplates: PROMPT_TEMPLATES,
    });
  });

  // ============================================================
  // Autenticação (E-mail/Senha com bcrypt + JWT)
  // ============================================================
  app.post('/api/auth/register', async (req: Request, res: Response) => {
    try {
      if (!enforceRateLimit(res, `register:${req.ip}`, 5, 60 * 60_000)) return;

      const { name, email, password } = req.body as {
        name?: unknown;
        email?: unknown;
        password?: unknown;
      };

      if (typeof name !== 'string' || name.trim().length < 2 || name.trim().length > 80) {
        res.status(400).json({ error: 'Informe um nome válido (mínimo 2 caracteres).' });
        return;
      }
      if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
        res.status(400).json({ error: 'Informe um e-mail válido.' });
        return;
      }
      if (typeof password !== 'string' || password.length < 6 || password.length > 128) {
        res.status(400).json({ error: 'A senha precisa ter pelo menos 6 caracteres.' });
        return;
      }

      const existing = await getUserByEmail(email);
      if (existing) {
        res.status(409).json({ error: 'Já existe uma conta cadastrada com este e-mail.' });
        return;
      }

      const passwordHash = await hashPassword(password);
      const user = await createUser({
        name: name.trim(),
        email: email.trim().toLowerCase(),
        passwordHash,
      });

      const verification = await issueVerificationEmail(user);
      setSessionCookie(res, user);
      res.status(201).json({ user: toUserProfile(user), ...verification });
    } catch (err) {
      console.error('[Auth] Erro no cadastro:', err);
      res.status(500).json({ error: 'Não foi possível criar a conta agora.' });
    }
  });

  app.post('/api/auth/login', async (req: Request, res: Response) => {
    try {
      const { email, password } = req.body as { email?: unknown; password?: unknown };

      if (typeof email !== 'string' || typeof password !== 'string') {
        res.status(400).json({ error: 'Informe e-mail e senha.' });
        return;
      }

      const emailKey = email.trim().toLowerCase();
      if (
        !enforceRateLimit(res, `login-ip:${req.ip}`, 30, 15 * 60_000) ||
        !enforceRateLimit(res, `login:${req.ip}:${emailKey}`, 10, 15 * 60_000)
      ) {
        return;
      }

      const user = await getUserByEmail(email);
      if (!user) {
        res.status(401).json({ error: 'E-mail ou senha incorretos.' });
        return;
      }

      if (user.status === 'BANNED') {
        res.status(403).json({ error: 'Esta conta foi suspensa pela administração.' });
        return;
      }

      const valid = await verifyPassword(password, user.passwordHash);
      if (!valid) {
        res.status(401).json({ error: 'E-mail ou senha incorretos.' });
        return;
      }

      setSessionCookie(res, user);
      res.json({ user: toUserProfile(user) });
    } catch (err) {
      console.error('[Auth] Erro no login:', err);
      res.status(500).json({ error: 'Não foi possível autenticar agora.' });
    }
  });

  app.post('/api/auth/logout', (_req: Request, res: Response) => {
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    res.json({
      user: toUserProfile(req.authUser!),
    });
  });

  app.post('/api/auth/verify-email', async (req: Request, res: Response) => {
    try {
      if (!enforceRateLimit(res, `verify-email:${req.ip}`, 20, 15 * 60_000)) return;

      const token = (req.body as { token?: unknown })?.token;
      if (typeof token !== 'string' || token.trim().length < 16) {
        res.status(400).json({ error: 'Link de verificação inválido.' });
        return;
      }

      const user = await verifyEmailByTokenHash(hashAuthToken(token.trim()));
      if (!user) {
        res.status(400).json({ error: 'Link de verificação inválido ou expirado.' });
        return;
      }

      res.json({ ok: true, user });
    } catch (err) {
      console.error('[Auth] Erro ao verificar e-mail:', err);
      res.status(500).json({ error: 'Não foi possível verificar o e-mail agora.' });
    }
  });

  app.post(
    '/api/auth/resend-verification',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const user = req.authUser!;
        if (user.emailVerified) {
          res.status(400).json({ error: 'Seu e-mail já foi confirmado.' });
          return;
        }
        if (!enforceRateLimit(res, `resend-verification:${user.id}`, 3, 15 * 60_000)) return;

        const verification = await issueVerificationEmail(user);
        res.json({ ok: true, ...verification });
      } catch (err) {
        console.error('[Auth] Erro ao reenviar verificação:', err);
        res.status(500).json({ error: 'Não foi possível reenviar o e-mail agora.' });
      }
    },
  );

  app.post('/api/auth/forgot-password', async (req: Request, res: Response) => {
    try {
      const email = (req.body as { email?: unknown })?.email;
      if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
        res.status(400).json({ error: 'Informe um e-mail válido.' });
        return;
      }

      const emailKey = email.trim().toLowerCase();
      if (
        !enforceRateLimit(res, `forgot-ip:${req.ip}`, 10, 15 * 60_000) ||
        !enforceRateLimit(res, `forgot:${req.ip}:${emailKey}`, 5, 15 * 60_000)
      ) {
        return;
      }

      const genericMessage =
        'Se existir uma conta com este e-mail, enviaremos um link para redefinir a senha.';
      const user = await getUserByEmail(emailKey);
      if (!user) {
        res.json({ ok: true, message: genericMessage });
        return;
      }

      const token = generateAuthToken();
      const expiresAt = new Date(Date.now() + PASSWORD_RESET_TTL_MS);
      await setPasswordResetToken(user.id, hashAuthToken(token), expiresAt);

      let delivered = false;
      let devResetLink: string | undefined;
      try {
        const result = await sendPasswordResetEmail(user, token);
        delivered = result.delivered;
        if (!isProduction && !delivered) devResetLink = result.link;
      } catch (err) {
        console.error('[Email] Falha ao enviar redefinição de senha:', err);
      }

      res.json({
        ok: true,
        message: genericMessage,
        emailSent: delivered,
        ...(devResetLink ? { devResetLink } : {}),
      });
    } catch (err) {
      console.error('[Auth] Erro no forgot-password:', err);
      res.status(500).json({ error: 'Não foi possível processar a solicitação agora.' });
    }
  });

  app.post('/api/auth/reset-password', async (req: Request, res: Response) => {
    try {
      if (!enforceRateLimit(res, `reset-password:${req.ip}`, 10, 15 * 60_000)) return;

      const { token, password } = req.body as { token?: unknown; password?: unknown };
      if (typeof token !== 'string' || token.trim().length < 16) {
        res.status(400).json({ error: 'Link de redefinição inválido.' });
        return;
      }
      if (typeof password !== 'string' || password.length < 6 || password.length > 128) {
        res.status(400).json({ error: 'A senha precisa ter pelo menos 6 caracteres.' });
        return;
      }

      const passwordHash = await hashPassword(password);
      const result = await resetPasswordByTokenHash(hashAuthToken(token.trim()), passwordHash);
      if (!result.ok) {
        res.status(400).json({ error: result.error });
        return;
      }

      clearSessionCookie(res);
      res.json({ ok: true });
    } catch (err) {
      console.error('[Auth] Erro no reset-password:', err);
      res.status(500).json({ error: 'Não foi possível redefinir a senha agora.' });
    }
  });

  // ============================================================
  // Chat em Streaming SSE (/api/chat)
  // - Rate Limit 15 req/min por usuário
  // - Transação atômica para validação + desconto de 1 crédito
  // - Janela de contexto + System Prompt PT-BR no backend
  // - Fallback automático de modelo
  // ============================================================
  app.post('/api/chat', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const user = req.authUser!;

    // 1. Rate Limit
    const rate = checkRateLimit(user.id);
    res.setHeader('X-RateLimit-Remaining', String(rate.remaining));
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSeconds));
      res.status(429).json({
        error: `Muitas requisições seguidas. Aguarde ${rate.retryAfterSeconds}s antes de enviar outra mensagem.`,
        code: 'RATE_LIMITED',
      });
      return;
    }

    // 2. Validação rigorosa do payload
    const body = req.body as {
      modelId?: unknown;
      messages?: unknown;
      ghostMode?: unknown;
    };

    if (typeof body.modelId !== 'string' || !body.modelId.trim()) {
      res.status(400).json({ error: 'Selecione um modelo válido.' });
      return;
    }

    if (!Array.isArray(body.messages) || body.messages.length === 0 || body.messages.length > 100) {
      res.status(400).json({ error: 'Envie ao menos uma mensagem válida.' });
      return;
    }

    const sanitizedMessages: IncomingChatMessage[] = [];
    for (const raw of body.messages) {
      if (
        !raw ||
        typeof raw !== 'object' ||
        (raw.role !== 'user' && raw.role !== 'assistant') ||
        typeof raw.content !== 'string'
      ) {
        res.status(400).json({ error: 'Formato de mensagem inválido.' });
        return;
      }
      const trimmed = raw.content.trim();
      if (!trimmed) continue;
      sanitizedMessages.push({
        role: raw.role,
        content: trimmed.slice(0, 12_000),
      });
    }

    if (sanitizedMessages.length === 0) {
      res.status(400).json({ error: 'A mensagem não pode estar vazia.' });
      return;
    }

    const ghostMode = Boolean(body.ghostMode);

    // 3. Exige chave da AI/ML API configurada (env ou painel administrativo)
    const apiKey = await getActiveAimlApiKey();
    if (!apiKey) {
      res.status(503).json({
        error: 'Serviço de IA não configurado. Configure a chave AIMLAPI_KEY no painel administrativo.',
        code: 'AI_NOT_CONFIGURED',
      });
      return;
    }

    // 4. Reserva e débito atômico de crédito (evita race conditions)
    const reservation = await reserveChatCredit(user.id, body.modelId.trim());
    if (!reservation.ok) {
      res.status(reservation.status).json({ error: reservation.error, code: reservation.code });
      return;
    }

    // 4. Inicia Server-Sent Events (SSE)
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const sendEvent = (event: string, data: unknown) => {
      if (!res.writableEnded) {
        res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      }
    };

    const abortController = new AbortController();
    req.on('close', () => {
      abortController.abort();
    });

    let emittedAnyToken = false;

    try {
      await streamChatCompletion({
        requestedModel: reservation.model,
        messages: sanitizedMessages,
        signal: abortController.signal,
        callbacks: {
          onMeta: (meta) => {
            sendEvent('meta', {
              ...meta,
              remainingCredits: reservation.user.messageCredits,
              monthlyLimit: reservation.user.monthlyLimit,
              ergoUsedThisMonth: reservation.user.ergoUsedThisMonth,
            });
          },
          onToken: (chunk) => {
            emittedAnyToken = true;
            sendEvent('token', { content: chunk });
          },
          onComplete: async (usage) => {
            await recordMessageLog({
              userId: user.id,
              modelId: reservation.model.id,
              executedModelId: usage.executedModelId,
              fallbackUsed: usage.fallbackUsed,
              promptTokens: usage.promptTokens,
              completionTokens: usage.completionTokens,
              estimatedCostUsd: usage.estimatedCostUsd,
              ghostMode,
            });

            sendEvent('done', {
              executedModelId: usage.executedModelId,
              fallbackUsed: usage.fallbackUsed,
              remainingCredits: reservation.user.messageCredits,
              monthlyLimit: reservation.user.monthlyLimit,
              ergoUsedThisMonth: reservation.user.ergoUsedThisMonth,
            });
          },
        },
      });
    } catch (err) {
      console.error('[Chat] Erro durante streaming:', err);
      // Estorna o crédito atomicamente se falhou antes de entregar tokens
      if (!emittedAnyToken) {
        await refundChatCredit(user.id, reservation.model.id);
      }
      sendEvent('error', {
        message: 'Não foi possível concluir a resposta da IA. Seu crédito foi preservado.',
      });
    } finally {
      if (!res.writableEnded) {
        res.end();
      }
    }
  });

  // ============================================================
  // Checkout Pix & Webhook Mercado Pago (/api/webhooks/pix)
  // ============================================================
  app.post('/api/pix/checkout', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const planId = req.body?.plan as PlanTier | undefined;
      if (!planId || !['STARTER', 'PRO', 'VIP'].includes(planId)) {
        res.status(400).json({ error: 'Selecione um plano pago válido (Starter, Pro ou VIP).' });
        return;
      }

      const checkout = await createPixCheckout(req.authUser!.id, planId);
      if (!checkout) {
        res.status(400).json({ error: 'Não foi possível gerar a cobrança Pix.' });
        return;
      }

      res.status(201).json(checkout);
    } catch (err) {
      console.error('[Pix] Erro ao gerar checkout:', err);
      res.status(500).json({ error: 'Falha ao gerar o QR Code Pix. Tente novamente.' });
    }
  });

  app.get('/api/pix/status/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const txId = String(req.params['id'] ?? '');
    const tx = await getPixTransaction(txId);
    if (!tx || tx.userId !== req.authUser!.id) {
      res.status(404).json({ error: 'Cobrança Pix não encontrada.' });
      return;
    }

    res.json({
      transactionId: tx.id,
      status: tx.status,
      plan: tx.plan,
      paidAt: tx.paidAt,
      user: toUserProfile(req.authUser!),
    });
  });

  app.post('/api/webhooks/pix', async (req: Request, res: Response) => {
    try {
      const webhookSecret = process.env['MERCADOPAGO_WEBHOOK_SECRET']?.trim();
      const body = req.body as {
        transactionId?: string;
        action?: string;
        data?: { id?: string };
      };

      // Fluxo oficial de Webhook Mercado Pago com validação HMAC
      if (webhookSecret) {
        const signatureHeader = String(req.headers['x-signature'] ?? '');
        const requestId = String(req.headers['x-request-id'] ?? '');
        const dataId = String(body?.data?.id ?? '');

        const parts = Object.fromEntries(
          signatureHeader.split(',').map((kv) => {
            const [k, v] = kv.trim().split('=');
            return [k, v];
          }),
        );
        const ts = parts['ts'];
        const v1 = parts['v1'];

        if (!ts || !v1) {
          res.status(401).json({ error: 'Assinatura de webhook ausente.' });
          return;
        }

        const manifest = `id:${dataId};request-id:${requestId};ts:${ts};`;
        const expected = crypto.createHmac('sha256', webhookSecret).update(manifest).digest('hex');

        const sigBuf = Buffer.from(v1);
        const expectedBuf = Buffer.from(expected);
        if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
          res.status(401).json({ error: 'Assinatura de webhook inválida.' });
          return;
        }
      } else if (isProduction) {
        res.status(503).json({ error: 'MERCADOPAGO_WEBHOOK_SECRET não configurado no servidor.' });
        return;
      }

      const targetId = body?.data?.id || body?.transactionId;
      if (!targetId) {
        res.status(400).json({ error: 'Identificador de transação ausente no webhook.' });
        return;
      }

      const result = await approvePixTransaction(String(targetId));
      if (!result.ok) {
        res.status(404).json({ error: result.error });
        return;
      }

      res.json({
        received: true,
        approved: true,
        alreadyApproved: result.alreadyApproved,
        transactionId: result.transaction.id,
      });
    } catch (err) {
      console.error('[Webhook Pix] Erro:', err);
      res.status(500).json({ error: 'Erro interno ao processar confirmação Pix.' });
    }
  });

  // ============================================================
  // Dashboard Administrativo (/api/admin/*) — Protegido por Role ADMIN
  // ============================================================
  app.get('/api/admin/overview', requireAdmin, async (_req: AuthenticatedRequest, res: Response) => {
    res.json(await getAdminOverviewStats());
  });

  app.get('/api/admin/users', requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
    const search = typeof req.query['search'] === 'string' ? req.query['search'] : '';
    const page = Number(req.query['page'] || 1);
    const pageSize = Number(req.query['pageSize'] || 6);
    res.json(await listUsersPaginated({ search, page, pageSize }));
  });

  app.patch('/api/admin/users/:id', requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
    const targetId = String(req.params['id'] ?? '');
    const body = req.body as {
      addCredits?: unknown;
      plan?: unknown;
      status?: unknown;
    };

    if (targetId === req.authUser!.id && body.status === 'BANNED') {
      res.status(400).json({ error: 'Você não pode suspender a sua própria conta administrativa.' });
      return;
    }

    const updated = await adminUpdateUser(targetId, {
      addCredits: typeof body.addCredits === 'number' ? body.addCredits : undefined,
      plan: typeof body.plan === 'string' ? (body.plan as PlanTier) : undefined,
      status: typeof body.status === 'string' ? (body.status as UserStatus) : undefined,
    });

    if (!updated) {
      res.status(404).json({ error: 'Usuário não encontrado.' });
      return;
    }

    res.json({ user: updated });
  });

  app.get('/api/admin/models', requireAdmin, async (_req: AuthenticatedRequest, res: Response) => {
    res.json({ models: await listModels() });
  });

  app.patch('/api/admin/models/:id', requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
    const modelId = decodeURIComponent(String(req.params['id'] ?? ''));
    const body = req.body as {
      enabled?: unknown;
      minPlan?: unknown;
      fallbackModelId?: unknown;
    };

    const updated = await updateModelConfig(modelId, {
      enabled: typeof body.enabled === 'boolean' ? body.enabled : undefined,
      minPlan: typeof body.minPlan === 'string' ? (body.minPlan as PlanTier) : undefined,
      fallbackModelId:
        body.fallbackModelId === null || typeof body.fallbackModelId === 'string'
          ? (body.fallbackModelId as string | null)
          : undefined,
    });

    if (!updated) {
      res.status(404).json({ error: 'Modelo não encontrado.' });
      return;
    }

    res.json({ model: updated });
  });

  app.get('/api/admin/settings', requireAdmin, async (_req: AuthenticatedRequest, res: Response) => {
    res.json(await getPublicGlobalSettings());
  });

  app.patch('/api/admin/settings', requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
    const body = req.body as {
      aimlApiKey?: unknown;
      contextWindowSize?: unknown;
      systemPrompt?: unknown;
      usdToBrlRate?: unknown;
    };

    const updated = await updateGlobalSettings({
      aimlApiKey:
        body.aimlApiKey === null || typeof body.aimlApiKey === 'string'
          ? (body.aimlApiKey as string | null)
          : undefined,
      contextWindowSize: typeof body.contextWindowSize === 'number' ? body.contextWindowSize : undefined,
      systemPrompt: typeof body.systemPrompt === 'string' ? body.systemPrompt : undefined,
      usdToBrlRate: typeof body.usdToBrlRate === 'number' ? body.usdToBrlRate : undefined,
    });

    res.json(updated);
  });

  // ============================================================
  // Vite Middleware (Dev) ou Estáticos (Prod)
  // ============================================================
  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[LivreAI] Servidor rodando em http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('[LivreAI] Falha fatal ao iniciar servidor:', err);
  process.exit(1);
});
