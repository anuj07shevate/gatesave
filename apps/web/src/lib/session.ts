import crypto from 'node:crypto';
import { cookies } from 'next/headers';
import { and, eq } from 'drizzle-orm';
import {
  buildKeyRing,
  decryptSecret,
  encryptSecret,
  getDb,
  organizations,
  users,
  type GateSaveDb,
  type Organization,
  type User,
} from '@gatesave/db';
import { getWebEnv } from '@/env';

export const SESSION_COOKIE_NAME = 'gatesave_session';
export const PLAYGROUND_KEY_COOKIE_NAME = 'gatesave_pg_key';
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

export interface SessionPayload {
  userId: string;
  orgId: string;
  email: string;
  role: 'owner' | 'admin' | 'member' | 'demo';
  exp: number;
}

function signData(encodedPayload: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(encodedPayload).digest('base64url');
}

export function createSessionToken(payload: Omit<SessionPayload, 'exp'>): string {
  const env = getWebEnv();
  const full: SessionPayload = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS,
  };
  const encoded = Buffer.from(JSON.stringify(full), 'utf8').toString('base64url');
  const sig = signData(encoded, env.SESSION_SECRET);
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string | undefined): SessionPayload | null {
  if (!token) return null;
  const dot = token.indexOf('.');
  if (dot <= 0) return null;
  const encoded = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (!encoded || !sig) return null;

  const env = getWebEnv();
  const expectedSig = signData(encoded, env.SESSION_SECRET);
  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8'),
    ) as SessionPayload;
    if (!parsed.userId || !parsed.orgId || parsed.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export async function setSessionCookie(payload: Omit<SessionPayload, 'exp'>): Promise<void> {
  const env = getWebEnv();
  const token = createSessionToken(payload);
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    secure: env.NODE_ENV === 'production',
    maxAge: SESSION_TTL_SECONDS,
  });
}

export async function clearSessionCookies(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.delete(SESSION_COOKIE_NAME);
  cookieStore.delete(PLAYGROUND_KEY_COOKIE_NAME);
}

export async function setPlaygroundKeyCookie(rawVirtualKey: string): Promise<void> {
  const env = getWebEnv();
  const ring = buildKeyRing(
    env.ENCRYPTION_KEY,
    env.ENCRYPTION_KEY_VERSION,
    env.ENCRYPTION_PREVIOUS_KEYS,
  );
  const encrypted = encryptSecret(rawVirtualKey, ring);
  const cookieStore = await cookies();
  cookieStore.set(PLAYGROUND_KEY_COOKIE_NAME, encrypted, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    secure: env.NODE_ENV === 'production',
    maxAge: SESSION_TTL_SECONDS,
  });
}

export async function getPlaygroundKeyCookie(): Promise<string | null> {
  const env = getWebEnv();
  const cookieStore = await cookies();
  const raw = cookieStore.get(PLAYGROUND_KEY_COOKIE_NAME)?.value;
  if (!raw) return null;
  try {
    const ring = buildKeyRing(
      env.ENCRYPTION_KEY,
      env.ENCRYPTION_KEY_VERSION,
      env.ENCRYPTION_PREVIOUS_KEYS,
    );
    return decryptSecret(raw, ring);
  } catch {
    return null;
  }
}

export interface AuthSession {
  user: Omit<User, 'passwordHash'>;
  org: Organization;
}

export async function getAuthSession(customDb?: GateSaveDb): Promise<AuthSession | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  const payload = verifySessionToken(token);
  if (!payload) return null;

  const db = customDb ?? getDb().db;
  const rows = await db
    .select({
      user: users,
      org: organizations,
    })
    .from(users)
    .innerJoin(organizations, eq(users.orgId, organizations.id))
    .where(and(eq(users.id, payload.userId), eq(users.orgId, payload.orgId)))
    .limit(1);

  const row = rows[0];
  if (!row) return null;

  const { passwordHash: _omitted, ...safeUser } = row.user;
  return { user: safeUser, org: row.org };
}
