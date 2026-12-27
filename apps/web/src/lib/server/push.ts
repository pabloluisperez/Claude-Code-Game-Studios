/**
 * Web Push (ADR-039): out-of-app notices for challenges received, live
 * invites/rematches and playable cup ties. Disabled silently when the VAPID
 * env vars are missing. Every send is fire-and-forget: a push failure never
 * blocks or fails the game action that triggered it.
 * Bots never subscribe (they can't log in), so they never receive pushes.
 */
import { setVapidDetails, sendNotification } from 'web-push';
import { db, pushSubscriptions, playthroughs, eq, and } from '@smt/db';

export interface PushMessage {
  title: string;
  body: string;
  url: string;
}

export interface PushSub {
  endpoint: string;
  p256dh: string;
  auth: string;
}

const env = (k: string) => process.env[k]?.trim() || undefined;

/** Public VAPID key for the browser, or null when push is disabled. */
export function vapidPublicKey(): string | null {
  return env('VAPID_PUBLIC_KEY') && env('VAPID_PRIVATE_KEY') ? env('VAPID_PUBLIC_KEY')! : null;
}

let configured = false;
function defaultSender(sub: PushSub, payload: string): Promise<unknown> {
  if (!configured) {
    setVapidDetails(env('VAPID_SUBJECT') ?? 'mailto:admin@localhost', env('VAPID_PUBLIC_KEY')!, env('VAPID_PRIVATE_KEY')!);
    configured = true;
  }
  return sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, payload, { TTL: 3600 });
}

export interface PushDeps {
  list: (userId: string) => Promise<PushSub[]>;
  remove: (endpoint: string) => Promise<void>;
  send: (sub: PushSub, payload: string) => Promise<unknown>;
}

const dbDeps: PushDeps = {
  list: (userId) =>
    db.select({ endpoint: pushSubscriptions.endpoint, p256dh: pushSubscriptions.p256dh, auth: pushSubscriptions.auth })
      .from(pushSubscriptions).where(eq(pushSubscriptions.userId, userId)),
  remove: async (endpoint) => { await db.delete(pushSubscriptions).where(eq(pushSubscriptions.endpoint, endpoint)); },
  send: defaultSender,
};

/** Send to every device of the user; drop subscriptions the push service says are gone. Returns sends that succeeded. */
export async function sendPush(userId: string, msg: PushMessage, deps: PushDeps = dbDeps): Promise<number> {
  const subs = await deps.list(userId);
  const payload = JSON.stringify(msg);
  let ok = 0;
  await Promise.all(subs.map(async (s) => {
    try {
      await deps.send(s, payload);
      ok++;
    } catch (err) {
      const code = (err as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) await deps.remove(s.endpoint);
    }
  }));
  return ok;
}

/** Fire-and-forget notify by user id (no-op when push is disabled). Never throws. */
export function notify(userId: string | null | undefined, msg: PushMessage): void {
  if (!userId || !vapidPublicKey()) return;
  void sendPush(userId, msg).catch(() => {});
}

/** Same, addressed by career (playthrough) id. */
export function notifyCareer(playthroughId: string, msg: PushMessage): void {
  if (!vapidPublicKey()) return;
  void db.select({ userId: playthroughs.userId }).from(playthroughs).where(eq(playthroughs.id, playthroughId)).limit(1)
    .then(([r]) => notify(r?.userId, msg))
    .catch(() => {});
}

export async function saveSubscription(userId: string, sub: PushSub): Promise<void> {
  await db.insert(pushSubscriptions).values({ userId, ...sub })
    .onConflictDoUpdate({ target: pushSubscriptions.endpoint, set: { userId, p256dh: sub.p256dh, auth: sub.auth } });
}

export async function deleteSubscription(userId: string, endpoint: string): Promise<void> {
  await db.delete(pushSubscriptions).where(and(eq(pushSubscriptions.userId, userId), eq(pushSubscriptions.endpoint, endpoint)));
}
