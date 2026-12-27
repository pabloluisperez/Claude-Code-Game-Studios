<!-- /comunidad/copa — Copa Comunidad (ADR-038). -->
<script lang="ts">
  import type { PageData, ActionData } from './$types';
  import { enhance } from '$app/forms';
  import ClubShield from '$lib/components/club-shield.svelte';

  let { data, form }: { data: PageData; form: ActionData } = $props();
  const v = $derived(data.view);
  const roundName = (r: number, total: number) => {
    const left = total - r; // 0 = final
    return left === 0 ? 'Final' : left === 1 ? 'Semifinales' : left === 2 ? 'Cuartos' : `Ronda ${r}`;
  };
  const rounds = $derived(Array.from({ length: v.cup.rounds }, (_, i) => i + 1));
  const left = $derived.by(() => {
    if (!v.cup.roundDeadline) return '';
    const ms = new Date(v.cup.roundDeadline).getTime() - Date.now();
    if (ms <= 0) return 'cerrando ronda…';
    const h = Math.floor(ms / 3_600_000);
    return h >= 24 ? `quedan ${Math.floor(h / 24)} d ${h % 24} h` : `quedan ${h} h ${Math.floor((ms % 3_600_000) / 60_000)} min`;
  });
  type Side = NonNullable<(typeof v.ties)[number]['a']>;
  const legText = (l: { homeScore: number | null; awayScore: number | null; state: string } | null) =>
    !l ? '–' : l.state === 'completed' || l.state === 'forfeit' ? `${l.homeScore}-${l.awayScore}${l.state === 'forfeit' ? '*' : ''}` : l.state === 'started' ? 'en juego' : 'pendiente';
</script>

<svelte:head><title>Copa Comunidad #{v.cup.number}</title></svelte:head>

<div class="mx-auto max-w-6xl space-y-4">
  <a class="link text-sm" href="/comunidad">← Comunidad</a>
  <header class="flex flex-wrap items-end justify-between gap-3">
    <div>
      <h1 class="text-3xl font-black">🏆 Copa Comunidad #{v.cup.number}</h1>
      <p class="text-sm opacity-70">
        {v.cup.size} clubes · eliminatorias a ida y vuelta · cada uno juega su partido en el campo del rival · {data.roundHours} h por ronda · premio {data.prize}.000 €
      </p>
    </div>
    {#if v.cup.state === 'running'}
      <span class="badge badge-lg badge-warning">{roundName(v.cup.round, v.cup.rounds)} · {left}</span>
    {:else if v.cup.state === 'open'}
      <span class="badge badge-lg badge-info">Inscripción abierta · {v.entries.length}/{v.cup.size}</span>
    {/if}
  </header>

  {#if form && 'error' in form && form.error}<div class="alert alert-error" role="alert">{form.error}</div>{/if}
  {#if form && 'joined' in form}<div class="alert alert-success" role="status">{form.started ? '¡Cuadro completo! La copa ha empezado.' : 'Inscrito. La copa empieza al llenarse el cuadro.'}</div>{/if}

  {#if v.cup.state === 'open'}
    <section class="card bg-base-200">
      <div class="card-body gap-3">
        <div class="flex flex-wrap items-center gap-3">
          {#if !data.myPlaythroughId}
            <p class="text-sm">Necesitas una carrera para jugar.</p>
          {:else if v.joined}
            <span class="badge badge-success">Estás inscrito</span>
            <form method="POST" action="?/leave" use:enhance><button class="btn btn-ghost btn-sm">Borrarme</button></form>
          {:else}
            <form method="POST" action="?/join" use:enhance><button class="btn btn-warning">Apuntarme a la copa</button></form>
          {/if}
          <span class="text-sm opacity-70">Empieza al llenarse el cuadro (o a las 24 h si hay al menos 4). Se siembra por ELO.</span>
        </div>
        <progress class="progress progress-warning" value={v.entries.length} max={v.cup.size} aria-label="Inscritos"></progress>
        {#if v.entries.length > 0}
          <ul class="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {#each v.entries as e (e.pt)}
              <li class="flex items-center gap-2 rounded-lg bg-base-100/40 px-3 py-2 text-sm">
                <ClubShield name={e.clubName} primaryColor={e.kitPrimary} secondaryColor={e.kitSecondary} size={24} />
                <span class="min-w-0 flex-1 truncate">{e.clubName}</span>
                <span class="font-mono text-xs opacity-60">{e.elo}</span>
              </li>
            {/each}
          </ul>
        {/if}
      </div>
    </section>
  {:else}
    {#if v.cup.winner}
      <section class="card bg-gradient-to-r from-amber-500/30 to-base-200 ring-1 ring-amber-400/50">
        <div class="card-body flex-row items-center gap-4">
          <span class="text-5xl" aria-hidden="true">🏆</span>
          <ClubShield name={v.cup.winner.clubName} primaryColor={v.cup.winner.kitPrimary} secondaryColor={v.cup.winner.kitSecondary} size={56} />
          <div>
            <p class="text-sm uppercase tracking-wider opacity-70">Campeón</p>
            <p class="text-2xl font-black">{v.cup.winner.clubName}</p>
            <p class="text-sm opacity-70">{v.cup.winner.username}</p>
          </div>
        </div>
      </section>
    {/if}

    <div class="grid gap-4 overflow-x-auto pb-2" style="grid-template-columns: repeat({v.cup.rounds}, minmax(240px, 1fr))">
      {#each rounds as r (r)}
        <section aria-label={roundName(r, v.cup.rounds)} class="flex flex-col justify-around gap-3">
          <h2 class="text-center text-sm font-bold uppercase tracking-wider opacity-70">{roundName(r, v.cup.rounds)}</h2>
          {#each v.ties.filter((t) => t.round === r) as t (t.id)}
            {@const rows = [['a', t.a, t.aGoals], ['b', t.b, t.bGoals]] as const}
            <article class="rounded-xl bg-base-200 p-3 text-sm ring-1 {t.mine ? 'ring-warning' : 'ring-base-content/10'}">
              {#each rows as [k, side, goals] (k)}
                {@const s = side as Side | null}
                {@const won = !!s && t.winner === s.pt}
                <div class="flex items-center gap-2 py-0.5 {t.winner && !won ? 'opacity-50' : ''}">
                  {#if s}<ClubShield name={s.clubName} primaryColor={s.kitPrimary} secondaryColor={s.kitSecondary} size={20} />{/if}
                  <span class="min-w-0 flex-1 truncate {won ? 'font-bold' : ''}">{s?.clubName ?? 'Por decidir'}</span>
                  <span class="font-mono font-bold">{goals ?? ''}</span>
                </div>
              {/each}
              <div class="mt-1 flex flex-wrap gap-x-3 text-xs opacity-70">
                <span>En casa de {t.b?.clubName ?? '?'}: {legText(t.legA)}</span>
                <span>En casa de {t.a?.clubName ?? '?'}: {legText(t.legB)}</span>
                {#if t.penalties}<span>Penaltis {t.penalties}</span>{/if}
              </div>
              {#if t.mine && !t.winner && v.cup.state === 'running' && r === v.cup.round}
                {#if !t.myLeg || t.myLeg.state === 'ready'}
                  <form method="POST" action="?/play" class="mt-2">
                    <input type="hidden" name="tieId" value={t.id} />
                    <button class="btn btn-warning btn-sm w-full">🎮 Jugar mi partido</button>
                  </form>
                {:else}
                  <p class="mt-2 text-xs">Ya jugaste tu partido. Esperando al rival (si no juega a tiempo, lo juega su asistente).</p>
                {/if}
              {/if}
            </article>
          {/each}
          {#if !v.ties.some((t) => t.round === r)}
            {#each Array.from({ length: v.cup.size / 2 ** r }) as _, i (i)}
              <div class="rounded-xl border border-dashed border-base-content/20 p-3 text-sm opacity-60">
                <p>Por decidir</p>
                <p>Por decidir</p>
              </div>
            {/each}
          {/if}
        </section>
      {/each}
    </div>
    <p class="text-xs opacity-60">* abandono (0–3). Si alguien no juega antes del final de la ronda, su partido lo juega un asistente.</p>
  {/if}

  {#if data.past.length > 0}
    <section class="card bg-base-200">
      <div class="card-body gap-2">
        <h2 class="card-title text-lg">Palmarés</h2>
        <ul class="text-sm space-y-1">
          {#each data.past as p (p.number)}
            <li>🏆 Copa #{p.number}: {#if p.code}<a class="link" href="/comunidad/{p.code}">{p.clubName}</a>{:else}{p.clubName}{/if} <span class="opacity-60">({p.username})</span></li>
          {/each}
        </ul>
      </div>
    </section>
  {/if}
</div>
