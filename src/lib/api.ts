import type {
  AdminOverviewStats,
  GlobalSettingsPublic,
  ModelDefinition,
  PixCheckoutResponse,
  PlanDefinition,
  PlanTier,
  PromptTemplate,
  UserProfile,
  UserStatus,
} from '../shared/catalog';

export class ApiError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(path, { ...init, headers, credentials: 'same-origin' });
  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : null;

  if (!res.ok) {
    throw new ApiError(
      data?.error || 'Não foi possível concluir a solicitação.',
      res.status,
      data?.code,
    );
  }
  return data as T;
}

export async function fetchCatalog(): Promise<{
  plans: PlanDefinition[];
  models: ModelDefinition[];
  promptTemplates: PromptTemplate[];
}> {
  return apiRequest('/api/catalog');
}

export async function loginWithEmail(email: string, password: string): Promise<{
  user: UserProfile;
}> {
  return apiRequest<{ user: UserProfile }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
}

export async function registerWithEmail(
  name: string,
  email: string,
  password: string,
): Promise<{
  user: UserProfile;
  emailSent: boolean;
  devVerificationLink?: string;
}> {
  return apiRequest('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ name, email, password }),
  });
}

export async function logoutSession(): Promise<void> {
  await apiRequest('/api/auth/logout', { method: 'POST' });
}

export async function fetchCurrentUser(): Promise<{
  user: UserProfile;
}> {
  return apiRequest('/api/auth/me');
}

export async function verifyEmailToken(token: string): Promise<{
  ok: boolean;
  user: UserProfile;
}> {
  return apiRequest('/api/auth/verify-email', {
    method: 'POST',
    body: JSON.stringify({ token }),
  });
}

export async function resendVerificationEmail(): Promise<{
  ok: boolean;
  emailSent: boolean;
  devVerificationLink?: string;
}> {
  return apiRequest('/api/auth/resend-verification', { method: 'POST' });
}

export async function requestPasswordReset(email: string): Promise<{
  ok: boolean;
  message: string;
  emailSent?: boolean;
  devResetLink?: string;
}> {
  return apiRequest('/api/auth/forgot-password', {
    method: 'POST',
    body: JSON.stringify({ email }),
  });
}

export async function resetPasswordWithToken(
  token: string,
  password: string,
): Promise<{ ok: boolean }> {
  return apiRequest('/api/auth/reset-password', {
    method: 'POST',
    body: JSON.stringify({ token, password }),
  });
}

export async function createPixOrder(plan: PlanTier): Promise<PixCheckoutResponse> {
  return apiRequest('/api/pix/checkout', {
    method: 'POST',
    body: JSON.stringify({ plan }),
  });
}

export async function checkPixOrderStatus(transactionId: string): Promise<{
  transactionId: string;
  status: string;
  plan: PlanTier;
  paidAt: string | null;
  user: UserProfile;
}> {
  return apiRequest(`/api/pix/status/${encodeURIComponent(transactionId)}`);
}

export interface ChatStreamMeta {
  requestedModelId: string;
  executedModelId: string;
  fallbackUsed: boolean;
  remainingCredits: number;
  monthlyLimit: number;
  ergoUsedThisMonth: number;
}

export interface ChatStreamDone {
  executedModelId: string;
  fallbackUsed: boolean;
  remainingCredits: number;
  monthlyLimit: number;
  ergoUsedThisMonth: number;
}

export async function streamChatRequest(params: {
  modelId: string;
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
  ghostMode: boolean;
  signal?: AbortSignal;
  onMeta: (meta: ChatStreamMeta) => void;
  onToken: (token: string) => void;
  onDone: (done: ChatStreamDone) => void;
}): Promise<void> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };

  const response = await fetch('/api/chat', {
    method: 'POST',
    headers,
    credentials: 'same-origin',
    signal: params.signal,
    body: JSON.stringify({
      modelId: params.modelId,
      messages: params.messages,
      ghostMode: params.ghostMode,
    }),
  });

  if (!response.ok) {
    let payload: { error?: string; code?: string } = {};
    try {
      payload = await response.json();
    } catch {
      // ignore parse failure
    }
    throw new ApiError(
      payload.error || 'Erro ao processar sua mensagem.',
      response.status,
      payload.code,
    );
  }

  const reader = response.body?.getReader();
  if (!reader) {
    throw new ApiError('Stream indisponível neste navegador.', 500);
  }

  const decoder = new TextDecoder('utf-8');
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const events = buffer.split('\n\n');
    buffer = events.pop() ?? '';

    for (const rawEvent of events) {
      const lines = rawEvent.split('\n');
      let eventName = 'message';
      let dataStr = '';

      for (const line of lines) {
        if (line.startsWith('event:')) {
          eventName = line.slice(6).trim();
        } else if (line.startsWith('data:')) {
          dataStr += line.slice(5).trim();
        }
      }

      if (!dataStr) continue;
      const parsed = JSON.parse(dataStr);

      if (eventName === 'meta') {
        params.onMeta(parsed as ChatStreamMeta);
      } else if (eventName === 'token') {
        params.onToken(String(parsed.content ?? ''));
      } else if (eventName === 'done') {
        params.onDone(parsed as ChatStreamDone);
      } else if (eventName === 'error') {
        throw new ApiError(String(parsed.message || 'Erro no streaming.'), 500);
      }
    }
  }
}

// ============================================================
// Admin API
// ============================================================
export async function fetchAdminOverview(): Promise<AdminOverviewStats> {
  return apiRequest('/api/admin/overview');
}

export async function fetchAdminUsers(params: {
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
  const qs = new URLSearchParams();
  if (params.search) qs.set('search', params.search);
  if (params.page) qs.set('page', String(params.page));
  if (params.pageSize) qs.set('pageSize', String(params.pageSize));
  return apiRequest(`/api/admin/users?${qs.toString()}`);
}

export async function patchAdminUser(
  userId: string,
  patch: { addCredits?: number; plan?: PlanTier; status?: UserStatus },
): Promise<{ user: UserProfile }> {
  return apiRequest(`/api/admin/users/${encodeURIComponent(userId)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
}

export async function fetchAdminModels(): Promise<{ models: ModelDefinition[] }> {
  return apiRequest('/api/admin/models');
}

export async function patchAdminModel(
  modelId: string,
  patch: { enabled?: boolean; minPlan?: PlanTier; fallbackModelId?: string | null },
): Promise<{ model: ModelDefinition }> {
  return apiRequest(`/api/admin/models/${encodeURIComponent(modelId)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
}

export async function fetchAdminSettings(): Promise<GlobalSettingsPublic> {
  return apiRequest('/api/admin/settings');
}

export async function patchAdminSettings(patch: {
  aimlApiKey?: string | null;
  contextWindowSize?: number;
  systemPrompt?: string;
  usdToBrlRate?: number;
}): Promise<GlobalSettingsPublic> {
  return apiRequest('/api/admin/settings', {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
}
