<!--
  Live 1v1 room (ADR-036): lobby → play over the /live socket (lockstep) →
  official result from the server → replay.
-->
<script lang="ts">
  import type { PageData, ActionData } from './$types';
  import { enhance } from '$app/forms';
  import { invalidateAll } from '$app/navigation';
  import { onDestroy } from 'svelte';
  import { io, type Socket } from 'socket.io-client';
  import { LIVE_PAUSES_PER_SIDE, LIVE_PAUSE_MS, type LiveClientToServerEvents, type LiveServerToClientEvents, type LiveFrames, type LiveCommandRequest } from '@smt/shared/types/live';
  import type { ArcadeConfig, ArcadeCommand } from '@smt/shared/sim/arcade/index';
  import ArcadeMatch from '$lib/arcade/ArcadeMatch.svelte';
  import ClubShield from '$lib/components/club-shield.svelte';
  import { matchLock } from '$lib/stores/match-lock';

  let { data, form }: { data: PageData; form: ActionData } = $props();

  type LiveLink = {
    side: 'home' | 'away'; delay: number; frames: LiveFrames; sent: number; send: (t: number, m: number) => void;
    commands: ArcadeCommand[]; pause: () => void; resume: () => void; command: (c: LiveCommandRequest) => void;
  };
  let livePause = $state<{ side: 'home' | 'away'; until: number } | null>(null);
  let pausesUsed = $state({ home: 0, away: 0 });
  let phase = $state<'lobby' | 'connecting' | 'waiting' | 'playing' | 'ended' | 'error'>('lobby');
  let link = $state.raw<LiveLink | null>(null);
  let liveConfig = $state.raw<ArcadeConfig | null>(null);
  let matchKey = $state(0);
  let rivalOnline = $state(true);
  let result = $state<{ homeScore: number; awayScore: number; forfeitSide: 'home' | 'away' | null } | null>(null);
  let errorMsg = $state('');
  let copied = $state(false);
  let watching = $state(false);
  let socket: Socket<LiveServerToClientEvents, LiveClientToServerEvents> | null = null;

  const isPlayer = $derived(data.role === 'host' || data.role === 'guest');
  const mySide = $derived(data.role === 'guest' ? 'away' : 'home');
  const shareUrl = $derived(typeof location === 'undefined' ? `/directo/${data.id}` : `${location.origin}/directo/${data.id}`);

  // Host waits for a rival: poll the room until someone joins.
  $effect(() => {
    if (data.state !== 'waiting' || data.role !== 'host') return;
    const t = setInterval(() => void invalidateAll(), 2500);
    return () => clearInterval(t);
  });

  // After the final whistle: poll so a rival's rematch invite shows up.
  $effect(() => {
    if (!isPlayer || !(result ?? data.result) || data.rematch) return;
    const t = setInterval(() => void invalidateAll(), 4000);
    return () => clearInterval(t);
  });

  function enter(): void {
    if (socket) return;
    phase = 'connecting';
    socket = io('/live', { withCredentials: true, transports: ['websocket'] });
    socket.on('connect', () => socket?.emit('live:join', data.id));
    socket.on('connect_error', () => { errorMsg = 'No se pudo conectar con el servidor de partidos.'; phase = 'error'; });
    socket.on('live:waiting', () => { if (phase !== 'playing') phase = 'waiting'; });
    socket.on('live:error', (d) => { errorMsg = d.message; phase = 'error'; });
    socket.on('live:start', (d) => {
      const frames: LiveFrames = { home: d.frames.home.slice(), away: d.frames.away.slice() };
      link = {
        side: d.side, delay: d.delay, frames, sent: d.sent, send: (t, m) => socket?.emit('live:input', t, m),
        commands: d.commands.slice(),
        pause: () => socket?.emit('live:pause'),
        resume: () => socket?.emit('live:resume'),
        command: (c) => socket?.emit('live:command', c),
      };
      livePause = d.pause ? { side: d.pause.side, until: Date.now() + d.pause.remainingMs } : null;
      pausesUsed = { ...d.pausesUsed };
      liveConfig = d.config;
      rivalOnline = true;
      matchKey++; // (re)mount: a rejoin fast-forwards through the history
      phase = 'playing';
      matchLock.set(true);
    });
    socket.on('live:frames', (f) => {
      if (!link) return;
      const fr = link.frames;
      // Append, skipping anything we already hold (overlap after a rejoin).
      const skip = fr.home.length - (f.from - 1);
      if (skip < 0) return; // gap: a rejoin will resend the history
      for (let i = skip; i < f.home.length; i++) { fr.home.push(f.home[i]!); fr.away.push(f.away[i]!); }
    });
    socket.on('live:paused', (d) => {
      livePause = { side: d.side, until: Date.now() + d.remainingMs };
      pausesUsed[d.side]++;
    });
    socket.on('live:resumed', () => { livePause = null; });
    socket.on('live:command', (c) => { link?.commands.push(c); });
    socket.on('live:opponent', (d) => { rivalOnline = d.connected; });
    socket.on('live:end', (d) => {
      result = d;
      phase = 'ended';
      matchLock.set(false);
      socket?.disconnect();
      void invalidateAll();
    });
  }

  async function copy(): Promise<void> {
    try { await navigator.clipboard.writeText(shareUrl); copied = true; setTimeout(() => (copied = false), 1500); } catch { /* visible anyway */ }
  }

  const outcome = $derived.by(() => {
    const r = result ?? data.result;
    if (!r) return '';
    const mine = mySide === 'home' ? r.homeScore - r.awayScore : r.awayScore - r.homeScore;
    const tag = r.forfeitSide ? (r.forfeitSide === mySide ? ' (abandonaste)' : ' (el rival abandonó)') : '';
    if (!isPlayer) return r.homeScore === r.awayScore ? 'Empate' : '';
    return (mine > 0 ? '¡Victoria!' : mine < 0 ? 'Derrota' : 'Empate') + tag;
  });

  onDestroy(() => { socket?.disconnect(); matchLock.set(false); });
</script>

<svelte:head><title>Amistoso en directo</title></svelte:head>

{#if phase === 'playing' && link && liveConfig}
  <div class="mx-auto max-w-6xl space-y-2">
    <div class="flex items-center justify-between text-sm">
      <span class="font-bold">🔴 En directo · {liveConfig.home.name} vs {liveConfig.away.name}</span>
      {#if !rivalOnline}<span class="badge badge-warning">El rival se ha desconectado: tiene 20 s para volver</span>{/if}
    </div>
    <div class="h-[calc(100dvh-9rem)] min-h-[360px] overflow-hidden rounded-lg">
      {#key matchKey}
        <ArcadeMatch config={liveConfig} mode="live" live={link} {livePause} livePausesUsed={pausesUsed[link.side]} />
      {/key}
    </div>
  </div>
{:else}
  <div class="mx-auto max-w-3xl space-y-4">
    <a class="link text-sm" href="/comunidad">← Comunidad</a>
    <h1 class="text-2xl font-bold">🔴 Amistoso en directo</h1>

    {#if form && 'error' in form && form.error}<div class="alert alert-error" role="alert">{form.error}</div>{/if}
    {#if phase === 'error'}<div class="alert alert-error" role="alert">{errorMsg}</div>{/if}

    <section class="card bg-base-200">
      <div class="card-body">
        <div class="flex items-center justify-around gap-4 text-center">
          <div class="flex flex-col items-center gap-1">
            {#if data.host}<ClubShield name={data.host.clubName} primaryColor={data.host.kitPrimary} secondaryColor={data.host.kitSecondary} size={56} />{/if}
            <b>{data.host?.clubName ?? '—'}</b><span class="text-xs opacity-60">{data.host?.username} · local</span>
          </div>
          <div class="text-3xl font-black font-mono">
            {#if result ?? data.result}{(result ?? data.result)!.homeScore} – {(result ?? data.result)!.awayScore}{:else}vs{/if}
          </div>
          <div class="flex flex-col items-center gap-1">
            {#if data.guest}
              <ClubShield name={data.guest.clubName} primaryColor={data.guest.kitPrimary} secondaryColor={data.guest.kitSecondary} size={56} />
              <b>{data.guest.clubName}</b><span class="text-xs opacity-60">{data.guest.username} · visitante</span>
            {:else}
              <div class="h-14 w-14 rounded-full border-2 border-dashed border-base-content/30 grid place-items-center text-2xl">?</div>
              <b>Esperando rival</b>
            {/if}
          </div>
        </div>
        <p class="text-center text-xs opacity-60">{data.lengthMinutes} min · Amistoso: no afecta a ninguna carrera</p>

        {#if result ?? data.result}
          <p class="text-center text-xl font-bold">{outcome}</p>
          {#if data.replay}
            <div class="flex justify-center"><button class="btn btn-primary btn-sm" onclick={() => (watching = !watching)}>{watching ? 'Ocultar repetición' : 'Ver repetición'}</button></div>
          {/if}
          {#if isPlayer}
            <div class="flex justify-center">
              {#if data.rematch && !data.rematch.mine}
                <a class="btn btn-accent" href="/directo/{data.rematch.id}" data-sveltekit-reload>¡Tu rival pide la revancha! Aceptar</a>
              {:else if data.rematch}
                <a class="btn btn-ghost btn-sm" href="/directo/{data.rematch.id}" data-sveltekit-reload>Revancha pedida · ir a la sala</a>
              {:else}
                <form method="POST" action="?/rematch"><button class="btn btn-accent btn-sm">Pedir la revancha</button></form>
              {/if}
            </div>
          {/if}
        {:else if data.state === 'waiting' && data.role === 'host'}
          <div class="space-y-2 text-center">
            {#if data.quick && !data.quick.expired}
              <p class="font-semibold">⚡ Buscando rival… el primer manager que pulse «Buscar rival» entra aquí.</p>
            {:else if data.quick}
              <p class="font-semibold">Nadie disponible ahora mismo. Prueba más tarde o comparte el código.</p>
            {/if}
            <p>Pásale este enlace o el código a tu rival{data.invitedOnly ? ' (solo puede entrar el manager invitado)' : ''}:</p>
            <div class="flex flex-wrap items-center justify-center gap-2">
              <code class="kbd kbd-lg">{data.code}</code>
              <button class="btn btn-sm" onclick={copy}>{copied ? '¡Copiado!' : 'Copiar enlace'}</button>
            </div>
            <p class="text-sm opacity-70"><span class="loading loading-dots loading-sm"></span> Esperando a que entre…</p>
            <form method="POST" action="?/cancel"><button class="btn btn-ghost btn-xs">Cerrar sala</button></form>
          </div>
        {:else if data.canJoin}
          <form method="POST" action="?/join" use:enhance class="text-center">
            <button class="btn btn-accent">Aceptar el amistoso</button>
          </form>
        {:else if isPlayer && (data.state === 'ready' || data.state === 'playing')}
          <div class="text-center space-y-2">
            {#if phase === 'lobby'}
              <button class="btn btn-accent btn-lg" onclick={enter}>¡Saltar al campo!</button>
              <p class="text-xs opacity-60">{LIVE_PAUSES_PER_SIDE} pausas de {LIVE_PAUSE_MS / 1000} s por equipo para hacer cambios. Si te vas más de 20 s, pierdes 0–3.</p>
            {:else}
              <p><span class="loading loading-spinner loading-sm"></span> {phase === 'connecting' ? 'Conectando…' : 'Esperando a que tu rival salte al campo…'}</p>
            {/if}
          </div>
        {/if}
      </div>
    </section>

    {#if watching && data.replay}
      <div class="h-[min(70dvh,640px)] min-h-[320px] overflow-hidden rounded-lg">
        <ArcadeMatch config={data.replay.config} mode="replay" inputLog={data.replay.homeLog} inputLog2={data.replay.awayLog} commands={data.replay.commands} />
      </div>
    {/if}
  </div>
{/if}
