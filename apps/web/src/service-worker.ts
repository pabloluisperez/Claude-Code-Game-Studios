/// <reference lib="webworker" />
/**
 * Service worker — Web Push only (ADR-039). No offline caching on purpose:
 * the game is server-authoritative and stale assets would only hurt.
 */
const sw = self as unknown as ServiceWorkerGlobalScope;

sw.addEventListener('install', () => void sw.skipWaiting());
sw.addEventListener('activate', (e) => e.waitUntil(sw.clients.claim()));

sw.addEventListener('push', (e) => {
  let msg = { title: 'Total Soccer Manager', body: '', url: '/comunidad' };
  try {
    msg = { ...msg, ...(e.data?.json() as Partial<typeof msg>) };
  } catch {
    /* non-JSON payload: keep defaults */
  }
  e.waitUntil(sw.registration.showNotification(msg.title, { body: msg.body, icon: '/favicon.png', data: { url: msg.url } }));
});

sw.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL((e.notification.data as { url?: string })?.url ?? '/comunidad', sw.location.origin).href;
  e.waitUntil(
    sw.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      const open = list.find((c) => c.url.startsWith(sw.location.origin)) as WindowClient | undefined;
      return open ? open.navigate(url).then((c) => c?.focus()) : sw.clients.openWindow(url);
    }),
  );
});
