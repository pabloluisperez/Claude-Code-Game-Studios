<!--
  2D viewer (ADR-034): full replay of an arcade match, or the match's goals
  re-enacted by the arcade engine (staged clips — display only).
-->
<script lang="ts">
  import type { PageData } from './$types';
  import { onMount } from 'svelte';
  import { arcade } from '@smt/shared';
  import ArcadeMatch from '$lib/arcade/ArcadeMatch.svelte';

  let { data }: { data: PageData } = $props();

  type Clip = { minute: number; side: 'home' | 'away'; scorerId: string | null; scorerName: string; scoreBefore: { home: number; away: number }; variant: number; seed: string };
  let clips = $state<Clip[]>([]);
  let preparing = $state(false);
  let current = $state(0);
  let done = $state(false);

  onMount(() => {
    if (data.kind !== 'goals') return;
    preparing = true;
    const goals = data.goals;
    const config = data.config;
    const out: Clip[] = [];
    let i = 0;
    // Search one clip per macrotask so the UI stays responsive.
    const next = () => {
      if (i >= goals.length) {
        clips = out;
        preparing = false;
        return;
      }
      const g = goals[i]!;
      const seed = `${config.seed}:${i}`;
      const found = arcade.findGoalHighlight({ ...config, seed }, g.side, g.scorerId, 48, { minute: g.minute, scoreBefore: g.scoreBefore });
      if (found) out.push({ ...g, variant: found.variant, seed });
      i++;
      setTimeout(next, 0);
    };
    setTimeout(next, 30);
  });

  function nextClip() {
    if (current + 1 < clips.length) current += 1;
    else done = true;
  }
</script>

<svelte:head><title>Visionado · {data.header.homeName} vs {data.header.awayName}</title></svelte:head>

<div class="max-w-6xl mx-auto space-y-3">
  <div class="flex items-center justify-between flex-wrap gap-2">
    <h1 class="text-xl font-bold">
      🎬 {data.header.homeName} <span class="font-mono">{data.header.homeScore}–{data.header.awayScore}</span> {data.header.awayName}
    </h1>
    <a class="btn btn-sm btn-ghost" href="/match/{data.fixtureId}">← Volver al partido</a>
  </div>

  {#if data.kind === 'goals' && data.staleReplay}
    <div class="alert alert-info text-sm">La repetición completa se grabó con una versión anterior del motor de juego; te mostramos los goles recreados.</div>
  {/if}
  {#if data.kind === 'replay'}
    <div class="h-[calc(100dvh-9rem)] min-h-[360px] overflow-hidden rounded-lg">
      <ArcadeMatch config={data.config} mode="replay" inputLog={data.inputLog} commands={data.commands} onExit={() => history.back()} />
    </div>
  {:else if preparing}
    <div class="card bg-base-200"><div class="card-body items-center">
      <span class="loading loading-dots loading-lg"></span>
      <p class="text-sm opacity-70">Preparando las jugadas…</p>
    </div></div>
  {:else if clips.length === 0}
    <div class="alert">Este partido no tuvo goles que mostrar.</div>
  {:else}
    {@const clip = clips[current]!}
    <div class="flex items-center gap-2 flex-wrap text-sm">
      {#each clips as c, idx}
        <button class="btn btn-xs {idx === current ? 'btn-primary' : 'btn-ghost'}" onclick={() => { current = idx; done = false; }}>
          {c.minute}' {c.scorerName}
        </button>
      {/each}
    </div>
    {#if done}
      <div class="card bg-base-200"><div class="card-body items-center gap-3">
        <p>Fin del resumen.</p>
        <button class="btn btn-primary btn-sm" onclick={() => { current = 0; done = false; }}>↺ Ver otra vez</button>
      </div></div>
    {:else}
      <div class="text-xs opacity-60">Minuto {clip.minute} · {clip.scorerName} · jugada recreada en 2D</div>
      {#key `${current}-${clip.variant}`}
        <div class="h-[calc(100dvh-12rem)] min-h-[360px] overflow-hidden rounded-lg">
        <ArcadeMatch
          config={{ ...data.config, seed: clip.seed }}
          mode="highlight"
          highlight={{ scoringSide: clip.side, scorerId: clip.scorerId, variant: clip.variant, context: { minute: clip.minute, scoreBefore: clip.scoreBefore } }}
          onFinish={nextClip}
        />
        </div>
      {/key}
    {/if}
  {/if}
</div>
