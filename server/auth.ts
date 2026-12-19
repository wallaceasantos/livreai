import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import type { NextFunction, Request, Response } from 'express';
import type { Role } from '../src/shared/catalog.ts';
import { getUserById, type StoredUser } from './store.ts';

const EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');

function getSigningSecret(): string {
  const configured = process.env['AUTH_SECRET']?.trim();
  return configured && configured.length >= 16 ? configured : EPHEMERAL_SECRET;
}

export interface SessionPayload {
  sub: string;
  email: string;
  role: Role;
  pv: number;
  iat: number;
  exp: number;
}

function passwordVersionOf(passwordChangedAt?: string | null): number {
  return passwordChangedAt ? new Date(passwordChangedAt).getTime() : 0;
}

export interface AuthenticatedRequest extends Request {
  authUser?: StoredUser;
  session?: SessionPayload;
}

const TOKEN_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 dias

export const SESSION_COOKIE_NAME = 'livreai_session';

export function buildSessionCookie(token: string): {
  name: string;
  value: string;
  options: {
    httpOnly: boolean;
    sameSite: 'lax';
    secure: boolean;
    maxAge: number;
    path: string;
  };
} {
  return {
    name: SESSION_COOKIE_NAME,
    value: token,
    options: {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env['NODE_ENV'] === 'production',
      maxAge: TOKEN_TTL_SECONDS * 1000,
      path: '/',
    },
  };
}

function base64UrlEncode(input: string): string {
  return Buffer.from(input, 'utf8').toString('base64url');
}

function base64UrlDecode(input: string): string {
  return Buffer.from(input, 'base64url').toString('utf8');
}

export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, 10);
}

export async function verifyPassword(plain: string, hash: string): Promise<boolean> {
  if (!hash.startsWith('$2')) return false;
  return bcrypt.compare(plain, hash);
}

export function signSessionToken(
  user: Pick<StoredUser, 'id' | 'email' | 'role'> & { passwordChangedAt?: string | null },
): string {
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const now = Math.floor(Date.now() / 1000);
  const payloadObj: SessionPayload = {
    sub: user.id,
    email: user.email,
    role: user.role,
    pv: passwordVersionOf(user.passwordChangedAt),
    iat: now,
    exp: now + TOKEN_TTL_SECONDS,
  };
  const payload = base64UrlEncode(JSON.stringify(payloadObj));
  const signature = crypto
    .createHmac('sha256', getSigningSecret())
    .update(`${header}.${payload}`)
    .digest('base64url');

  return `${header}.${payload}.${signature}`;
}

export function verifySessionToken(token: string): SessionPayload | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, payload, signature] = parts;
  if (!header || !payload || !signature) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(`${header}.${payload}`)
    .digest('base64url');

  const sigBuf = Buffer.from(signature);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

  try {
    const decoded = JSON.parse(base64UrlDecode(payload)) as SessionPayload;
    const now = Math.floor(Date.now() / 1000);
    if (!decoded.sub || !decoded.exp || decoded.exp < now) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

export function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice('Bearer '.length).trim();
  return token.length > 0 ? token : null;
}

export function extractSessionToken(req: Request): string | null {
  const cookieToken = req.cookies?.[SESSION_COOKIE_NAME];
  if (typeof cookieToken === 'string' && cookieToken.length > 0) {
    return cookieToken;
  }
  return extractBearerToken(req);
}

export async function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const token = extractSessionToken(req);
    if (!token) {
      res.status(401).json({ error: 'Sessão não autenticada. Faça login para continuar.' });
      return;
    }

    const payload = verifySessionToken(token);
    if (!payload) {
      res.status(401).json({ error: 'Sessão expirada ou inválida. Entre novamente.' });
      return;
    }

    const user = await getUserById(payload.sub);
    if (!user) {
      res.status(401).json({ error: 'Conta não encontrada.' });
      return;
    }

    // Invalida sessões emitidas antes da última troca de senha
    if ((payload.pv ?? 0) !== passwordVersionOf(user.passwordChangedAt)) {
      res.status(401).json({ error: 'Sessão expirada após alteração de senha. Entre novamente.' });
      return;
    }

    if (user.status === 'BANNED') {
      res.status(403).json({ error: 'Sua conta foi suspensa pela administração.' });
      return;
    }

    req.session = payload;
    req.authUser = user;
    next();
  } catch (err) {
    next(err);
  }
}

export function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  requireAuth(req, res, () => {
    if (!req.authUser || req.authUser.role !== 'ADMIN') {
      res.status(403).json({ error: 'Acesso restrito a administradores.' });
      return;
    }
    next();
  }).catch(next);
}
