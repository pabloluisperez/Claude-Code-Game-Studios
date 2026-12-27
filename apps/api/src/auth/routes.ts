import { Hono } from 'hono';
import { setCookie, deleteCookie } from 'hono/cookie';
import { zValidator } from '@hono/zod-validator';
import { eq } from 'drizzle-orm';
import { db, users } from '@smt/db';
import { signupSchema, loginSchema } from '@smt/shared/schemas/auth';
import { hashPassword, verifyPassword } from './password.js';
import { generateSessionToken, createSession, invalidateSession } from './session.js';
import { requireUser } from './middleware.js';
import { RATE_LIMITS, checkLimit, clientKey, isLimited } from '../lib/rate-limit.js';
import type { AuthEnv } from './middleware.js';

const COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: 'Lax' as const,
  secure: process.env['NODE_ENV'] === 'production',
  path: '/',
  maxAge: 60 * 60 * 24 * 30
};

export const authRoutes = new Hono<AuthEnv>()
  .post('/signup', zValidator('json', signupSchema), async (c) => {
    const { email, username, password } = c.req.valid('json');

    const passwordHash = await hashPassword(password);
    // Unique email/username clash → no row. One generic 409 for both so signup
    // can't be used to enumerate registered emails.
    const [user] = await db
      .insert(users)
      .values({ email, username, passwordHash })
      .onConflictDoNothing()
      .returning({ id: users.id, email: users.email, username: users.username });

    if (!user) return c.json({ error: 'Usuario o email ya en uso' }, 409);

    const token = generateSessionToken();
    await createSession(token, user.id);
    setCookie(c, 'session', token, COOKIE_OPTIONS);

    return c.json({ user: { id: user.id, email: user.email, username: user.username } }, 201);
  })

  .post('/login', zValidator('json', loginSchema), async (c) => {
    const { email, password } = c.req.valid('json');

    // ponytail: in-memory, per-process — N API replicas = N× the limit; move the
    // buckets to Redis if the API is ever scaled out. Behind the web proxy every
    // login shares the web server's address, so this is effectively per email.
    const limitKey = `loginFail:${clientKey(c)}:${email.toLowerCase()}`;
    if (isLimited(limitKey, RATE_LIMITS.loginFail)) {
      return c.json({ error: 'Demasiados intentos. Prueba más tarde.' }, 429);
    }
    const fail = () => {
      checkLimit(limitKey, RATE_LIMITS.loginFail);
      return c.json({ error: 'Invalid credentials' }, 401);
    };

    const user = await db.query.users.findFirst({ where: eq(users.email, email) });
    // Launch bots (ADR-037) have no usable password and can never log in.
    if (!user || user.isBot) return fail();

    const valid = await verifyPassword(user.passwordHash, password);
    if (!valid) return fail();

    const token = generateSessionToken();
    await createSession(token, user.id);
    setCookie(c, 'session', token, COOKIE_OPTIONS);

    return c.json({ user: { id: user.id, email: user.email, username: user.username } });
  })

  .post('/logout', requireUser, async (c) => {
    const session = c.get('session');
    await invalidateSession(session.id);
    deleteCookie(c, 'session', { path: '/' });
    return c.json({ ok: true });
  })

  .get('/me', requireUser, (c) => {
    const user = c.get('user');
    return c.json({ id: user.id, email: user.email, username: user.username });
  });
