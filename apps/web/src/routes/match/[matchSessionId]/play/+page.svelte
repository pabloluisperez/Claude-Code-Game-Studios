<!--
  Arcade play page (ADR-034). Plays the user's fixture in real time; at the
  final whistle the input log is POSTed and the SERVER replays it to decide
  the official result, then we land on the usual match recap.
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
  let lastLog = $state('');
  let lastCommands = $state('[]');

  const labels: Record<string, string> = { facil: 'Fácil', normal: 'Normal', dificil: 'Difícil', leyenda: 'Leyenda' };

  async function post(action: string, fields: Record<string, string>) {
    const body = new FormData();
    for (const [k, v] of Object.entries(fields)) body.set(k, v);
    const res = await fetch(`?/${action}`, { method: 'POST', body, headers: { 'x-sveltekit-action': 'true' } });
    return deserialize(await res.text());
  }

  function onStart() {
    matchLock.set(true);
    void post('start', { sessionId: data.sessionId });
  }

  async function submit(inputLog: string, commands: string) {
    status = 'submitting';
    lastLog = inputLog;
    lastCommands = commands;
    try {
      const r = await post('submit', { sessionId: data.sessionId, inputLog, commands });
      if (r.type === 'success') {
        matchLock.set(false);
        await goto(`/match/${data.fixtureId}?return=dashboard&done=1&arcade=1`, { invalidateAll: true });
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

<svelte:head><title>Jugar · {data.config.home.shortName} vs {data.config.away.shortName}</title></svelte:head>

<div class="max-w-6xl mx-auto space-y-3">
  <div class="flex items-center justify-between flex-wrap gap-2">
    <h1 class="text-xl font-bold">
      🎮 {data.config.home.name} <span class="opacity-50">vs</span> {data.config.away.name}
    </h1>
    <div class="text-xs opacity-70">
      Dificultad <span class="badge badge-sm">{labels[data.difficulty]}</span>
      · {data.lengthMinutes} min
    </div>
  </div>

  {#if status === 'playing'}
    <div class="h-[calc(100dvh-9rem)] min-h-[360px] overflow-hidden rounded-lg">
    <ArcadeMatch
      config={data.config}
      mode="play"
      {onStart}
      onFinish={(r) => submit(r.inputLog, JSON.stringify(r.commands))}
      onExit={() => goto(`/match/${data.fixtureId}?return=dashboard`)}
    />
    </div>
  {:else if status === 'submitting'}
    <div class="card bg-base-200"><div class="card-body items-center text-center">
      <span class="loading loading-spinner loading-lg"></span>
      <p>El árbitro firma el acta… (el servidor valida el partido)</p>
    </div></div>
  {:else}
    <div class="alert alert-error flex-col items-start">
      <span>{errorMsg}</span>
      <div class="flex gap-2">
        <button class="btn btn-sm" onclick={() => submit(lastLog, lastCommands)}>Reintentar envío</button>
        <a class="btn btn-sm btn-ghost" href="/match/{data.fixtureId}?return=dashboard">Volver</a>
      </div>
    </div>
  {/if}
</div>
