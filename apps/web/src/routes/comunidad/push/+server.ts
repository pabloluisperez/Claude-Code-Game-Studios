/** /comunidad/push — save / remove this browser's Web Push subscription (ADR-039). */
import type { RequestHandler } from './$types';
import { error, json } from '@sveltejs/kit';
import { saveSubscription, deleteSubscription, vapidPublicKey } from '$lib/server/push';

/** Validate a PushSubscription.toJSON() body (https endpoint + both keys, sane lengths). */
function parseSub(b: unknown): { endpoint: string; p256dh: string; auth: string } | null {
  const o = b as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } } | null;
  const str = (v: unknown, max: number): v is string => typeof v === 'string' && v.length > 0 && v.length <= max;
  if (!o || !str(o.endpoint, 2000) || !str(o.keys?.p256dh, 200) || !str(o.keys?.auth, 100)) return null;
  if (!/^https:\/\//.test(o.endpoint)) return null;
  return { endpoint: o.endpoint, p256dh: o.keys!.p256dh as string, auth: o.keys!.auth as string };
}

export const POST: RequestHandler = async ({ request, locals }) => {
  if (!locals.user) throw error(401);
  if (!vapidPublicKey()) throw error(404, 'Push disabled');
  const sub = parseSub(await request.json().catch(() => null));
  if (!sub) throw error(400, 'Invalid subscription');
  await saveSubscription(locals.user.id, sub);
  return json({ ok: true });
};

export const DELETE: RequestHandler = async ({ request, locals }) => {
  if (!locals.user) throw error(401);
  const body = (await request.json().catch(() => null)) as { endpoint?: unknown } | null;
  if (typeof body?.endpoint !== 'string') throw error(400);
  await deleteSubscription(locals.user.id, body.endpoint);
  return json({ ok: true });
};
