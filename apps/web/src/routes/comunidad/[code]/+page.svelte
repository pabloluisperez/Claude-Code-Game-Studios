<!--
  /comunidad/[code] — visiting another manager's public career (ADR-035).
-->
<script lang="ts">
  import type { PageData, ActionData } from './$types';
  import { enhance } from '$app/forms';
  import ClubShield from '$lib/components/club-shield.svelte';

  let { data, form }: { data: PageData; form: ActionData } = $props();
  const c = $derived(data.career);
  const pct = (v: number) => Math.round(v * 100);
  const posLabel: Record<string, string> = { GK: 'POR', DEF: 'DEF', MID: 'MED', FWD: 'DEL' };
  let minutes = $state('4');
  let busy = $state(false);
</script>

<svelte:head><title>{c.clubName} · Comunidad</title></svelte:head>

<div class="max-w-5xl mx-auto space-y-4">
  <a class="link text-sm" href="/comunidad">← Comunidad</a>

  <header class="flex flex-wrap items-center gap-4">
    <ClubShield name={c.clubName} primaryColor={c.kitPrimary} secondaryColor={c.kitSecondary} size={64} />
    <div class="flex-1 min-w-0">
      <h1 class="text-2xl font-bold">{c.clubName}</h1>
      <p class="text-sm opacity-70">{c.city} · {data.league.divisionName} · Manager: {c.username} · Semana {c.currentWeek}</p>
    </div>
    <div class="stats stats-horizontal bg-base-200 text-center">
      <div class="stat py-2 px-4"><div class="stat-title text-xs">ELO</div><div class="stat-value text-xl">{c.elo}</div></div>
      <div class="stat py-2 px-4"><div class="stat-title text-xs">Aficionados online</div><div class="stat-value text-xl">{data.fans}</div></div>
      <div class="stat py-2 px-4"><div class="stat-title text-xs">Media del once</div><div class="stat-value text-xl">{data.squadRating}</div></div>
    </div>
  </header>

  {#if form && 'error' in form && form.error}
    <div class="alert alert-error" role="alert">{form.error}</div>
  {:else if form && 'visited' in form}
    <div class="alert alert-success" role="status">
      {form.rewarded ? `¡Gracias por venir! Le das ${data.eurK}.000 € y un aficionado más a ${c.clubName}.` : 'Visita registrada. Hoy el club ya no recibe más premios, pero tu racha suma.'}
    </div>
  {/if}

  {#if data.isMine}
    <div class="alert">Este es tu perfil público tal como lo ven los demás.</div>
  {:else}
    <div class="grid md:grid-cols-2 gap-4">
      <section class="card bg-base-200" aria-labelledby="afic">
        <div class="card-body gap-2">
          <h2 id="afic" class="card-title text-lg">🎟 Aficionado</h2>
          {#if data.fan}
            <p class="text-sm">Eres aficionado: {data.fan.visitDays} {data.fan.visitDays === 1 ? 'visita' : 'visitas'}.</p>
          {:else}
            <p class="text-sm">Hazte aficionado y pásate una vez al día: cada visita le da dinero y afición al club, y su grada se verá más llena.</p>
          {/if}
          <div class="flex gap-2">
            {#if data.fan?.visitedToday}
              <span class="badge badge-success">Ya has venido hoy</span>
            {:else}
              <form method="POST" action="?/visit" use:enhance>
                <button class="btn btn-primary btn-sm">{data.fan ? 'Visita diaria' : 'Hacerme aficionado'}</button>
              </form>
            {/if}
            {#if data.fan}
              <form method="POST" action="?/unfollow" use:enhance>
                <button class="btn btn-ghost btn-sm">Dejar de seguir</button>
              </form>
            {/if}
          </div>
        </div>
      </section>

      <section class="card bg-base-200" aria-labelledby="reto">
        <div class="card-body gap-2">
          <h2 id="reto" class="card-title text-lg">🎮 Retar a {c.clubName}</h2>
          <p class="text-sm">Juegas tú, de visitante en su estadio, contra su once manejado por la CPU con su táctica. Cuenta para el ranking; no afecta a ninguna de las dos carreras.</p>
          {#if data.hasCareer}
            <form method="POST" action="?/challenge" class="flex items-center gap-2" use:enhance={() => { busy = true; return async ({ update }) => { await update(); busy = false; }; }}>
              <label class="text-sm" for="min">Duración</label>
              <select id="min" name="min" class="select select-bordered select-sm" bind:value={minutes}>
                {#each data.lengths as m (m)}<option value={String(m)}>{m} min</option>{/each}
              </select>
              <button class="btn btn-accent btn-sm" disabled={busy || data.challengeBlockers.length > 0}>{busy ? 'Preparando…' : '¡Retar!'}</button>
            </form>
            {#if data.challengeBlockers.length > 0}
              <ul class="text-sm text-warning list-disc pl-5">
                {#each data.challengeBlockers as reason (reason)}<li>{reason}</li>{/each}
              </ul>
            {/if}
            <form method="POST" action="/directo?/create" class="flex items-center gap-2 border-t border-base-300 pt-2">
              <input type="hidden" name="invite" value={c.code} />
              <input type="hidden" name="min" value={minutes} />
              <button class="btn btn-error btn-sm">🔴 Invitar a amistoso en directo</button>
            </form>
          {:else}
            <p class="text-sm opacity-70">Necesitas una carrera para retar.</p>
          {/if}
        </div>
      </section>
    </div>
  {/if}

  {#if data.h2h}
    {@const h = data.h2h}
    <section class="card bg-base-200" aria-labelledby="h2h">
      <div class="card-body gap-2">
        <h2 id="h2h" class="card-title text-lg">⚔️ Cara a cara</h2>
        {#if h.total === 0}
          <p class="text-sm opacity-70">Todavía no os habéis enfrentado. ¡Rétale o invítale a un directo!</p>
        {:else}
          <p class="text-sm" data-testid="h2h-summary">
            <b class="text-success">{h.summary.w} G</b> · <b>{h.summary.d} E</b> · <b class="text-error">{h.summary.l} P</b>
            <span class="opacity-60">en {h.total} {h.total === 1 ? 'partido' : 'partidos'} (tus goles primero)</span>
          </p>
          <ul class="text-sm space-y-1">
            {#each h.items as m (m.kind + m.id)}
              <li class="flex items-center gap-2">
                <span class="badge badge-sm {m.kind === 'directo' ? 'badge-error' : m.kind === 'copa' ? 'badge-warning' : 'badge-ghost'}">{m.kind === 'directo' ? 'Directo' : m.kind === 'copa' ? 'Copa' : 'Reto'}</span>
                <a class="link link-hover font-mono" href={m.kind === 'directo' ? `/directo/${m.id}` : `/comunidad/reto/${m.id}`}>{m.mine}–{m.theirs}</a>
                <span class="opacity-60 text-xs">{m.mine > m.theirs ? 'Victoria' : m.mine < m.theirs ? 'Derrota' : 'Empate'}{m.kind !== 'directo' ? (m.iChallenged ? ' · en su campo' : ' · en tu campo') : ''}</span>
              </li>
            {/each}
          </ul>
        {/if}
      </div>
    </section>
  {/if}

  {#if data.seasons.length > 0}
    <section class="card bg-base-200" aria-labelledby="temporadas">
      <div class="card-body gap-1">
        <h2 id="temporadas" class="card-title text-lg">🏅 Temporadas de ranking</h2>
        <ul class="text-sm">
          {#each data.seasons as t (t.number)}
            <li>{t.rank <= 3 ? ['🥇', '🥈', '🥉'][t.rank - 1] : `${t.rank}º`} Temporada {t.number} <span class="opacity-60">· {t.elo} ELO</span></li>
          {/each}
        </ul>
      </div>
    </section>
  {/if}

  <div class="grid md:grid-cols-2 gap-4">
    <section class="card bg-base-200" aria-labelledby="estadio">
      <div class="card-body gap-2">
        <h2 id="estadio" class="card-title text-lg">🏟 Su estadio</h2>
        <div class="text-sm space-y-2">
          <div>
            <div class="flex justify-between"><span>Afluencia</span><span>{pct(data.ambience.crowd)} %</span></div>
            <progress class="progress progress-info" value={pct(data.ambience.crowd)} max="100" aria-label="Afluencia"></progress>
          </div>
          <div>
            <div class="flex justify-between"><span>Estado del césped</span><span>{pct(data.ambience.pitch)} %</span></div>
            <progress class="progress progress-success" value={pct(data.ambience.pitch)} max="100" aria-label="Césped"></progress>
          </div>
          <p class="opacity-70">Masa social: {c.fanBase.toLocaleString('es-ES')} aficionados.</p>
        </div>
        {#if data.recent.length > 0}
          <h3 class="font-semibold mt-2">Últimos resultados</h3>
          <ul class="text-sm space-y-1">
            {#each data.recent as r (r.id)}
              <li><span class="opacity-60">Sem. {r.week}</span> · {r.homeName} <b>{r.homeScore}–{r.awayScore}</b> {r.awayName}</li>
            {/each}
          </ul>
        {/if}
      </div>
    </section>

    <section class="card bg-base-200" aria-labelledby="plantilla">
      <div class="card-body gap-2">
        <h2 id="plantilla" class="card-title text-lg">👥 Plantilla</h2>
        {#if data.squad.length === 0}
          <p class="text-sm opacity-70">Plantilla no disponible.</p>
        {:else}
          <ul class="text-sm grid grid-cols-1 sm:grid-cols-2 gap-x-4">
            {#each data.squad as p, i (i)}
              <li class="flex justify-between gap-2 border-b border-base-300 py-0.5">
                <span class="truncate"><span class="opacity-60 w-9 inline-block">{posLabel[p.position] ?? p.position}</span>{p.name}</span>
                <span class="font-mono">{p.skill}</span>
              </li>
            {/each}
          </ul>
        {/if}
      </div>
    </section>
  </div>

  <section class="card bg-base-200" aria-labelledby="liga">
    <div class="card-body gap-2">
      <h2 id="liga" class="card-title text-lg">🏆 Su liga · {data.league.divisionName}</h2>
      {#if data.league.standings.length === 0}
        <p class="text-sm opacity-70">La liga aún no ha empezado.</p>
      {:else}
        <div class="overflow-x-auto">
          <table class="table table-xs sm:table-sm">
            <thead><tr><th>#</th><th>Club</th><th>PJ</th><th>G</th><th>E</th><th>P</th><th>DG</th><th class="text-right">Pts</th></tr></thead>
            <tbody>
              {#each data.league.standings as s, i (s.clubId)}
                <tr class={s.clubId === data.league.clubId ? 'bg-primary/15 font-semibold' : ''}>
                  <td>{i + 1}</td>
                  <td class="truncate max-w-[12rem]">{s.clubName}</td>
                  <td>{s.played}</td><td>{s.wins}</td><td>{s.draws}</td><td>{s.losses}</td>
                  <td>{s.goalsFor - s.goalsAgainst}</td>
                  <td class="text-right font-mono">{s.points}</td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      {/if}
    </div>
  </section>
</div>
