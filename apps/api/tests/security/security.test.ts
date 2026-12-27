/**
 * Security regression tests: auth required + ownership on user-data routes,
 * generic signup conflicts, login brute-force limit.
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { randomUUID } from 'node:crypto';
import { db, users, clubs, eq, inArray } from '@smt/db';
import { generateSessionToken, createSession } from '@smt/db/auth';
import { authRoutes } from '../../src/auth/routes.js';
import { clubRoutes } from '../../src/modules/clubs/routes.js';
import { createMeRoutes } from '../../src/modules/me/routes.js';
import { createMuseumRoutes } from '../../src/modules/museum/routes.js';
import { createStadiumUpgradesRoutes } from '../../src/modules/stadium-upgrades/routes.js';
import { createScoutingMarketRoutes } from '../../src/modules/scouting-market/routes.js';
import { _resetRateLimiterForTests } from '../../src/lib/rate-limit.js';

const dbReachable = await db
  .select({ ok: users.id })
  .from(users)
  .limit(1)
  .then(() => true)
  .catch(() => false);

const describeDB = dbReachable ? describe : describe.skip;

const routers = {
  auth: authRoutes,
  clubs: clubRoutes,
  me: createMeRoutes(),
  museum: createMuseumRoutes(),
  stadium: createStadiumUpgradesRoutes(),
  scouting: createScoutingMarketRoutes(),
};

function call(mod: keyof typeof routers, path: string, init: RequestInit = {}, token?: string) {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (token) headers['cookie'] = `session=${token}`;
  return routers[mod].fetch(new Request(`http://x${path}`, { ...init, headers }));
}

const userIds: string[] = [];

async function makeUser(): Promise<{ userId: string; clubId: string; token: string }> {
  const userId = randomUUID();
  userIds.push(userId);
  await db.insert(users).values({
    id: userId,
    email: `sec-${userId}@test.com`,
    username: `sec_${userId.slice(0, 8)}`,
    passwordHash: 'fake',
  });
  const clubId = randomUUID();
  await db.insert(clubs).values({ id: clubId, managerId: userId, name: `S ${clubId.slice(0, 4)}`, city: 'T', budget: 1000 });
  const token = generateSessionToken();
  await createSession(token, userId);
  return { userId, clubId, token };
}

describeDB('security: auth + ownership', () => {
  let a: Awaited<ReturnType<typeof makeUser>>;
  let b: Awaited<ReturnType<typeof makeUser>>;

  beforeAll(async () => {
    a = await makeUser();
    b = await makeUser();
  });

  afterAll(async () => {
    const extra = await db.select({ id: users.id }).from(users).where(inArray(users.email, signupEmails));
    const ids = [...userIds, ...extra.map((r) => r.id)];
    if (ids.length === 0) return;
    await db.delete(clubs).where(inArray(clubs.managerId, ids)).catch(() => undefined);
    await db.delete(users).where(inArray(users.id, ids)).catch(() => undefined);
  });

  it('test_user_data_endpoints_without_session_return_401', async () => {
    const cases: Array<[keyof typeof routers, string, string?]> = [
      ['auth', '/me'],
      ['clubs', '/'],
      ['clubs', `/${a.clubId}`],
      ['clubs', '/', 'POST'],
      ['me', '/delete-status'],
      ['me', '/export'],
      ['me', '/delete-request', 'POST'],
      ['museum', `/contents?clubId=${a.clubId}`],
      ['stadium', `/catalog?clubId=${a.clubId}`],
      ['stadium', '/buy', 'POST'],
      ['scouting', `/market?clubId=${a.clubId}`],
      ['scouting', '/offer', 'POST'],
    ];
    for (const [mod, path, method] of cases) {
      const res = await call(mod, path, { method: method ?? 'GET', body: method ? '{}' : undefined });
      expect(res.status, `${method ?? 'GET'} /${mod}${path}`).toBe(401);
    }
  });

  it('test_other_users_club_is_not_readable', async () => {
    expect((await call('clubs', `/${a.clubId}`, {}, a.token)).status).toBe(200);
    expect((await call('clubs', `/${a.clubId}`, {}, b.token)).status).toBe(404);
    expect((await call('museum', `/contents?clubId=${a.clubId}`, {}, b.token)).status).toBe(404);
    expect((await call('stadium', `/catalog?clubId=${a.clubId}`, {}, b.token)).status).toBe(404);
    expect((await call('stadium', `/history?clubId=${a.clubId}`, {}, b.token)).status).toBe(404);
  });

  const signupEmails: string[] = [];
  const signup = (email: string, username: string) => {
    signupEmails.push(email);
    return call('auth', '/signup', { method: 'POST', body: JSON.stringify({ email, username, password: 'correct-horse-1' }) });
  };

  it('test_duplicate_username_or_email_returns_generic_409', async () => {
    const tag = randomUUID().slice(0, 8);
    expect((await signup(`dup-${tag}@test.com`, `dup_${tag}`)).status).toBe(201);

    const sameUsername = await signup(`dup2-${tag}@test.com`, `dup_${tag}`);
    expect(sameUsername.status).toBe(409);
    const sameEmail = await signup(`dup-${tag}@test.com`, `dup2_${tag}`);
    expect(sameEmail.status).toBe(409);
    // Same message for both: signup must not reveal which emails are registered.
    expect(await sameUsername.json()).toEqual(await sameEmail.json());
  });

  describe('login rate limit', () => {
    beforeEach(() => _resetRateLimiterForTests());

    it('test_eleventh_failed_login_returns_429_even_with_right_password', async () => {
      const tag = randomUUID().slice(0, 8);
      const email = `rl-${tag}@test.com`;
      expect((await signup(email, `rl_${tag}`)).status).toBe(201);
      const login = (password: string) =>
        call('auth', '/login', { method: 'POST', body: JSON.stringify({ email, password }) });

      for (let i = 0; i < 10; i++) expect((await login('wrong-password')).status).toBe(401);
      expect((await login('wrong-password')).status).toBe(429);
      expect((await login('correct-horse-1')).status).toBe(429);
    });

    it('test_successful_login_is_not_counted', async () => {
      const tag = randomUUID().slice(0, 8);
      const email = `rl2-${tag}@test.com`;
      expect((await signup(email, `rl2_${tag}`)).status).toBe(201);
      for (let i = 0; i < 12; i++) {
        const res = await call('auth', '/login', { method: 'POST', body: JSON.stringify({ email, password: 'correct-horse-1' }) });
        expect(res.status).toBe(200);
      }
    });
  });
});

// Keep `eq` import used for future single-row cleanups without lint noise.
void eq;
