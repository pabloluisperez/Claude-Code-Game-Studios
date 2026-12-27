<!--
  "Avisarme fuera de la app" — Web Push opt-in (ADR-039). Hidden when the
  browser has no push support or the server has no VAPID key.
-->
<script lang="ts">
  import { onMount } from 'svelte';

  let { publicKey }: { publicKey: string } = $props();
  let supported = $state(false);
  let on = $state(false);
  let busy = $state(false);
  let msg = $state('');

  const keyBytes = (b64: string) => {
    const s = atob((b64 + '='.repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from(s, (c) => c.charCodeAt(0));
  };

  onMount(async () => {
    supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
    if (!supported) return;
    const reg = await navigator.serviceWorker.ready;
    on = Boolean(await reg.pushManager.getSubscription()) && Notification.permission === 'granted';
  });

  async function toggle(e: Event): Promise<void> {
    const box = e.currentTarget as HTMLInputElement;
    busy = true;
    msg = '';
    try {
      const reg = await navigator.serviceWorker.ready;
      const existing = await reg.pushManager.getSubscription();
      if (on) {
        if (existing) {
          await fetch('/comunidad/push', { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ endpoint: existing.endpoint }) });
          await existing.unsubscribe();
        }
        on = false;
        return;
      }
      if ((await Notification.requestPermission()) !== 'granted') {
        msg = 'El navegador ha bloqueado los avisos. Actívalos en los permisos del sitio.';
        return;
      }
      const sub = existing ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) }));
      const res = await fetch('/comunidad/push', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(sub.toJSON()) });
      if (!res.ok) throw new Error(String(res.status));
      on = true;
    } catch {
      msg = 'No se pudieron activar los avisos en este navegador.';
    } finally {
      busy = false;
      box.checked = on; // a denied/failed attempt must not leave the switch on
    }
  }
</script>

{#if supported}
  <section class="card bg-base-200" aria-labelledby="push-title">
    <div class="card-body p-4 flex-row items-center justify-between gap-3">
      <div>
        <h2 id="push-title" class="font-semibold">Avisarme fuera de la app</h2>
        <p class="text-xs opacity-70">Retos recibidos, invitaciones al directo y rondas de la Copa, aunque tengas la pestaña cerrada.</p>
        {#if msg}<p class="text-xs text-warning mt-1" role="status">{msg}</p>{/if}
      </div>
      <input type="checkbox" class="toggle toggle-accent" aria-label="Avisarme fuera de la app" checked={on} disabled={busy} onchange={toggle} />
    </div>
  </section>
{/if}
