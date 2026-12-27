<!--
  Ghost challenge play page (ADR-035): the challenger plays AWAY at the
  rival's ground; at the final whistle the server replays the input log.
-->
<script lang="ts">
  import type { PageData } from './$types';
  import { goto } from '$app/navigation';
  import { deserialize } from '$app/forms';
  import { onDestroy } from 'svelte';
  import { matchLock } from '$lib/stores/match-lock';
  import ArcadeMatch from '$lib/arcade/ArcadeMatch.svelte';

  let { data }: { data: PageData } = $props();

  let status = $state<'playing' | 'submitting' | 'error'>('playing');
  let errorMsg = $state('');
  let last = { inputLog: '', commands: '[]' };

  async function post(action: string, fields: Record<string, string> = {}) {
    const body = new FormData();
    for (const [k, v] of Object.entries(fields)) body.set(k, v);
    const res = await fetch(`?/${action}`, { method: 'POST', body, headers: { 'x-sveltekit-action': 'true' } });
    return deserialize(await res.text());
  }

  function onStart() {
    matchLock.set(true);
    void post('start');
  }

  async function submit(inputLog: string, commands: string) {
    status = 'submitting';
    last = { inputLog, commands };
    try {
      const r = await post('submit', { inputLog, commands });
      if (r.type === 'success') {
        matchLock.set(false);
        await goto(`/comunidad/reto/${data.id}?fin=1`, { invalidateAll: true });
        return;
      }
      errorMsg = r.type === 'failure' ? String((r.data as { error?: string } | undefined)?.error ?? 'Error') : 'Error de red';
    } catch {
      errorMsg = 'No se pudo enviar el resultado.';
    }
    status = 'error';
  }

  onDestroy(() => matchLock.set(false));
</script>

<svelte:head><title>Reto · {data.config.away.shortName} en {data.config.home.shortName}</title></svelte:head>

<div class="max-w-6xl mx-auto space-y-3">
  <div class="flex items-center justify-between flex-wrap gap-2">
    <h1 class="text-xl font-bold">🎮 Reto: {data.config.home.name} <span class="opacity-50">vs</span> {data.config.away.name}</h1>
    <div class="text-xs opacity-70">Juegas de visitante · {Math.round((data.config.halfSeconds ?? 180) / 30)} min</div>
  </div>

  {#if status === 'playing'}
    <div class="h-[calc(100dvh-9rem)] min-h-[360px] overflow-hidden rounded-lg">
      <ArcadeMatch
        config={data.config}
        mode="play"
        {onStart}
        onFinish={(r) => submit(r.inputLog, JSON.stringify(r.commands))}
        onExit={() => goto('/comunidad')}
      />
    </div>
  {:else if status === 'submitting'}
    <div class="card bg-base-200"><div class="card-body items-center text-center">
      <span class="loading loading-spinner loading-lg"></span>
      <p>Validando el partido…</p>
    </div></div>
  {:else}
    <div class="alert alert-error flex-col items-start">
      <span>{errorMsg}</span>
      <div class="flex gap-2">
        <button class="btn btn-sm" onclick={() => submit(last.inputLog, last.commands)}>Reintentar envío</button>
        <a class="btn btn-sm btn-ghost" href="/comunidad">Volver</a>
      </div>
    </div>
  {/if}
</div>
