<!--
  Primeros pasos: welcome dialog (first visit) + self-ticking checklist.
  Steps come from the server (lib/server/onboarding.ts). Hidden per career via
  localStorage once dismissed or completed; the sidebar "Guía" link reopens it
  with ?guia=1.
-->
<script lang="ts">
  import { page } from '$app/stores';
  import type { OnboardingStep } from '$lib/server/onboarding';

  let { steps, careerId }: { steps: OnboardingStep[]; careerId: string } = $props();

  const doneCount = $derived(steps.filter((s) => s.done).length);
  const next = $derived(steps.find((s) => !s.done) ?? null);
  const hideKey = $derived(`tsm-onboarding-hidden:${careerId}`);
  const forced = $derived($page.url.searchParams.get('guia') === '1');

  let hidden = $state(true);
  let welcome = $state(false);
  $effect(() => {
    hidden = !forced && (localStorage.getItem(hideKey) === '1' || doneCount === steps.length);
    welcome = forced || localStorage.getItem('tsm-welcome-seen') !== '1';
  });

  function closeWelcome(): void {
    localStorage.setItem('tsm-welcome-seen', '1');
    welcome = false;
  }
  function hide(): void {
    localStorage.setItem(hideKey, '1');
    hidden = true;
  }
</script>

{#if welcome}
  <div class="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4" role="dialog" aria-modal="true" aria-labelledby="welcome-title">
    <div class="card bg-base-100 w-full max-w-md max-h-[90dvh] overflow-y-auto shadow-xl">
      <div class="card-body gap-3 p-5">
        <h2 id="welcome-title" class="card-title text-xl">¡Bienvenido, míster! ⚽</h2>
        <p class="text-sm opacity-80">Acabas de coger las riendas de un club modesto. Así funciona:</p>
        <ol class="space-y-2 text-sm">
          <li><b>📅 Tú controlas el tiempo.</b> Nada pasa hasta que pulsas <b>«Avanzar semana»</b> en el panel. Juega cuando quieras, sin calendario compartido.</li>
          <li><b>⚽ Los partidos los decides tú.</b> El día de partido puedes jugarlo en modo arcade o dejar que se simule con tu alineación.</li>
          <li><b>💼 Gestiona el club.</b> Plantilla, fichajes, finanzas y estadio: cada decisión se nota semanas después.</li>
          <li><b>🌍 No estás solo.</b> En <b>Comunidad</b> visitas otros clubes, te haces aficionado, retas a rivales, juegas en directo y entras en la Copa.</li>
        </ol>
        <p class="text-xs opacity-60">Abajo tienes una lista de primeros pasos que se marca sola según juegas. Puedes reabrir esta guía desde el menú (❓ Guía).</p>
        <div class="card-actions justify-end">
          <button class="btn btn-primary" onclick={closeWelcome}>¡Vamos!</button>
        </div>
      </div>
    </div>
  </div>
{/if}

{#if !hidden}
  <section class="card bg-base-200 shadow border-l-4 border-primary" aria-labelledby="onb-title" data-testid="onboarding">
    <div class="card-body p-3 gap-2">
      <div class="flex items-center gap-2">
        <h2 id="onb-title" class="font-bold">Primeros pasos</h2>
        <span class="badge badge-primary badge-sm">{doneCount}/{steps.length}</span>
        <button class="btn btn-ghost btn-xs ml-auto" onclick={() => (welcome = true)}>Ver guía</button>
        <button class="btn btn-ghost btn-xs" onclick={hide} aria-label="Ocultar primeros pasos">Ocultar</button>
      </div>
      <progress class="progress progress-primary w-full" value={doneCount} max={steps.length}></progress>
      {#if next}
        <div class="rounded-lg bg-base-100 p-3">
          <p class="text-xs uppercase opacity-60">Siguiente paso</p>
          <p class="font-semibold">{next.title}</p>
          <p class="text-sm opacity-80">{next.hint}</p>
          <a class="btn btn-primary btn-sm mt-2" href={next.href}>{next.cta} →</a>
        </div>
      {/if}
      <ul class="grid gap-1 text-sm sm:grid-cols-2">
        {#each steps as s (s.key)}
          <li class="flex items-center gap-2">
            <span aria-hidden="true">{s.done ? '✅' : '⬜'}</span>
            {#if s.done}<span class="line-through opacity-60">{s.title}</span>{:else}<a class="link link-hover" href={s.href}>{s.title}</a>{/if}
            <span class="sr-only">{s.done ? '(hecho)' : '(pendiente)'}</span>
          </li>
        {/each}
      </ul>
    </div>
  </section>
{/if}
