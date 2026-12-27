import type { Handle, HandleFetch } from '@sveltejs/kit';
import { dev } from '$app/environment';
import { validateSessionToken } from '@smt/db/auth';

export const handle: Handle = async ({ event, resolve }) => {
  // /dev/* are debug tools (cascade-log leaks world state + seeds): dev server only.
  const p = event.url.pathname;
  if (!dev && (p === '/dev' || p.startsWith('/dev/'))) return new Response('Not found', { status: 404 });

  const token = event.cookies.get('session');

  if (token) {
    const result = await validateSessionToken(token);
    if (result) {
      event.locals.user = result.user;
      event.locals.session = result.session;
    } else {
      event.locals.user = null;
      event.locals.session = null;
      event.cookies.delete('session', { path: '/' });
    }
  } else {
    event.locals.user = null;
    event.locals.session = null;
  }

  return resolve(event);
};

/**
 * Production: server-side `fetch('/api/...')` (signup, login, museum…) has no
 * Vite proxy, so route it to the API container (`API_INTERNAL_URL`, e.g.
 * http://api:3001) with the user's cookies, and copy the API's Set-Cookie
 * (session) back to the browser. Unset in dev → the Vite proxy handles /api.
 */
export const handleFetch: HandleFetch = async ({ event, request, fetch }) => {
  const api = process.env['API_INTERNAL_URL'];
  const url = new URL(request.url);
  if (!api || url.origin !== event.url.origin || !url.pathname.startsWith('/api/')) return fetch(request);
  const headers = new Headers(request.headers);
  const cookie = event.request.headers.get('cookie');
  if (cookie) headers.set('cookie', cookie);
  const body = request.method === 'GET' || request.method === 'HEAD' ? undefined : await request.arrayBuffer();
  const res = await fetch(`${api.replace(/\/$/, '')}${url.pathname.slice(4)}${url.search}`, { method: request.method, headers, body, redirect: 'manual' });
  for (const sc of res.headers.getSetCookie()) {
    const [pair = '', ...attrs] = sc.split(';').map((s) => s.trim());
    const eq = pair.indexOf('=');
    if (eq <= 0) continue;
    const opts: Parameters<typeof event.cookies.set>[2] = { path: '/' };
    for (const a of attrs) {
      const [k = '', v = ''] = a.split('=');
      const key = k.toLowerCase();
      if (key === 'path') opts.path = v;
      else if (key === 'max-age') opts.maxAge = Number(v);
      else if (key === 'expires') opts.expires = new Date(v);
      else if (key === 'httponly') opts.httpOnly = true;
      else if (key === 'secure') opts.secure = true;
      else if (key === 'samesite') opts.sameSite = v.toLowerCase() as 'lax' | 'strict' | 'none';
    }
    event.cookies.set(pair.slice(0, eq), decodeURIComponent(pair.slice(eq + 1)), opts);
  }
  return res;
};
