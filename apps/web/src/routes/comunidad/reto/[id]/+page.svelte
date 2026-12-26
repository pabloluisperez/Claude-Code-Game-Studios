<!-- Ghost challenge result + replay (ADR-035). -->
<script lang="ts">
  import type { PageData } from './$types';
  import { page } from '$app/stores';
  import ArcadeMatch from '$lib/arcade/ArcadeMatch.svelte';

  let { data }: { data: PageData } = $props();
  let watching = $state(false);
  const c = $derived(data.config);
  const outcome = $derived.by(() => {
    if (data.homeScore == null || data.awayScore == null) return '';
    const awayWon = data.awayScore > data.homeScore;
    const draw = data.awayScore === data.homeScore;
    if (draw) return 'Empate';
    // Challenger is always the away side.
    if (data.role === 'defender') return awayWon ? 'Tu fantasma perdió' : 'Tu fantasma ganó';
    if (data.role === 'challenger') return awayWon ? '¡Victoria!' : 'Derrota';
    return awayWon ? `Gana ${c.away.name}` : `Gana ${c.home.name}`;
  });
</script>

<svelte:head><title>Reto · {c.home.shortName} {data.homeScore ?? ''}–{data.awayScore ?? ''} {c.away.shortName}</title></svelte:head>

<div class="max-w-5xl mx-auto space-y-4">
  <a class="link text-sm" href="/comunidad">← Comunidad</a>

  {#if $page.url.searchParams.get('abandono')}
    <div class="alert alert-warning">Saliste del reto a medias: cuenta como derrota 3–0.</div>
  {/if}

  <section class="card bg-base-200">
    <div class="card-body items-center text-center gap-2">
      <p class="text-sm opacity-70">{data.cup ? '🏆 Copa Comunidad' : 'Reto fantasma'} · en el estadio de {c.home.name}</p>
      <div class="flex items-center gap-4 text-2xl font-bold">
        <span>{c.home.name}</span>
        <span class="font-mono">{data.homeScore ?? '-'} – {data.awayScore ?? '-'}</span>
        <span>{c.away.name}</span>
      </div>
      {#if data.state === 'ready' || data.state === 'started'}
        <p>Reto pendiente de jugar.</p>
      {:else}
        <p class="text-lg">{outcome}{data.state === 'forfeit' ? ' (abandono)' : ''}</p>
        {#if data.eloDelta != null && data.role !== 'spectator'}
          <p class="font-mono {data.eloDelta >= 0 ? 'text-success' : 'text-error'}">ELO {data.eloDelta >= 0 ? '+' : ''}{data.eloDelta}</p>
        {/if}
      {/if}
      <div class="flex flex-wrap gap-2 justify-center">
        {#if data.replayable}
          <button class="btn btn-primary btn-sm" onclick={() => (watching = !watching)}>{watching ? 'Ocultar repetición' : 'Ver repetición'}</button>
        {:else if data.state === 'completed'}
          <span class="text-xs opacity-70">La repetición no está disponible (versión antigua del motor).</span>
        {/if}
        {#if data.cup}
          <a class="btn btn-warning btn-sm" href="/comunidad/copa">Volver a la copa</a>
        {:else if data.role === 'defender' && data.challengerCode}
          <a class="btn btn-accent btn-sm" href="/comunidad/{data.challengerCode}">Devolver el reto</a>
        {:else if data.role === 'challenger' && data.targetCode}
          <a class="btn btn-sm" href="/comunidad/{data.targetCode}">Volver a su perfil</a>
        {/if}
      </div>
    </div>
  </section>

  {#if watching && data.replayable && data.inputLog}
    <div class="h-[min(70dvh,640px)] min-h-[320px] overflow-hidden rounded-lg">
      <ArcadeMatch config={c} mode="replay" inputLog={data.inputLog} commands={data.commands} />
    </div>
  {/if}
</div>
