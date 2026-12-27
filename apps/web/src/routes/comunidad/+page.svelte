<!--
  /comunidad — async multiplayer hub (ADR-035). Careers never share a
  calendar: visits and challenges read a frozen view of another career.
-->
<script lang="ts">
  import type { PageData, ActionData } from './$types';
  import { enhance } from '$app/forms';
  import ClubShield from '$lib/components/club-shield.svelte';
  import PushToggle from '$lib/components/push-toggle.svelte';

  let { data, form }: { data: PageData; form: ActionData } = $props();

  const divisionLabel: Record<string, string> = { first: 'Primera', second: 'Segunda', third: '1ª RFEF', fourth: '2ª RFEF', fifth: '3ª RFEF' };
  let copied = $state(false);

  function shareUrl(code: string): string {
    return typeof location === 'undefined' ? `/comunidad/${code}` : `${location.origin}/comunidad/${code}`;
  }
  async function copy(code: string) {
    try {
      await navigator.clipboard.writeText(shareUrl(code));
      copied = true;
      setTimeout(() => (copied = false), 1500);
    } catch {
      /* clipboard blocked: the link is visible anyway */
    }
  }
</script>

<svelte:head><title>Comunidad</title></svelte:head>

<div class="max-w-5xl mx-auto space-y-4">
  <h1 class="text-2xl font-bold">🌍 Comunidad</h1>

  {#if !data.hasPlaythrough}
    <div class="alert">Empieza una carrera para entrar en la comunidad.</div>
  {:else}
    {#if form && 'error' in form && form.error}
      <div class="alert alert-error" role="alert">{form.error}</div>
    {:else if form && 'visited' in form}
      <div class="alert alert-success" role="status">
        Visita a {form.visited} registrada.
        {form.rewarded ? `Le has dado ${data.rules.eurK}.000 € y un aficionado más.` : 'Hoy ya no puede recibir más premios, pero tu racha suma.'}
      </div>
    {/if}

    {#if data.pushKey}<PushToggle publicKey={data.pushKey} />{/if}

    <section class="card bg-base-200" aria-labelledby="perfil">
      <div class="card-body gap-3">
        <h2 id="perfil" class="card-title text-lg">Tu club en la comunidad</h2>
        <div class="flex flex-wrap gap-4 text-sm">
          <div><span class="opacity-60">Ranking ELO</span> <b class="text-lg">{data.me.elo}</b></div>
          <div><span class="opacity-60">Aficionados online</span> <b class="text-lg">{data.me.fans}</b></div>
        </div>
        <form method="POST" action="?/visibility" use:enhance class="flex flex-wrap items-center gap-3">
          <input type="hidden" name="public" value={data.me.isPublic ? '0' : '1'} />
          <span class="text-sm">Carrera {data.me.isPublic ? 'pública' : 'privada'}</span>
          <button class="btn btn-sm {data.me.isPublic ? 'btn-ghost' : 'btn-primary'}">
            {data.me.isPublic ? 'Hacer privada' : 'Hacer pública'}
          </button>
        </form>
        {#if data.me.isPublic && data.me.code}
          <div class="flex flex-wrap items-center gap-2 text-sm">
            <span class="opacity-60">Tu código:</span>
            <code class="kbd">{data.me.code}</code>
            <a class="link" href="/comunidad/{data.me.code}">Ver mi perfil público</a>
            <button class="btn btn-xs" onclick={() => copy(data.me.code!)}>{copied ? '¡Copiado!' : 'Copiar enlace'}</button>
          </div>
        {/if}
        <p class="text-xs opacity-70">
          Pública = otros managers pueden ver tu club y tu liga, hacerse aficionados (una visita al día que te da dinero y
          afición, máx. {data.rules.cap} al día) y retarte: juegan contra tu once manejado por la CPU con tu táctica. Nada de
          esto toca tu calendario ni tus jugadores.
        </p>
      </div>
    </section>

    <a href="/comunidad/copa" class="card bg-gradient-to-r from-amber-500/25 to-base-200 ring-1 ring-amber-400/40 transition hover:ring-amber-400">
      <div class="card-body flex-row items-center gap-4 py-4">
        <span class="text-4xl" aria-hidden="true">🏆</span>
        <div class="flex-1">
          <h2 class="text-lg font-bold">Copa Comunidad</h2>
          <p class="text-sm opacity-80">Eliminatorias a ida y vuelta contra otros managers. Apúntate, juega tu partido cuando quieras dentro de la ronda y levanta el trofeo.</p>
        </div>
        <span class="btn btn-warning btn-sm">Ver copa</span>
      </div>
    </a>

    <section class="card bg-gradient-to-br from-red-900/40 to-base-200 ring-1 ring-red-500/30" aria-labelledby="directo">
      <div class="card-body gap-3">
        <h2 id="directo" class="card-title text-lg">🔴 Amistoso en directo</h2>
        <p class="text-sm opacity-80">Tú contra otro manager, a la vez y cada uno con su equipo. Crea una sala y pásale el enlace, o entra con su código.</p>
        <div class="flex flex-wrap items-center gap-3">
          <form method="POST" action="/directo?/quick" class="flex items-center gap-2">
            <button class="btn btn-accent btn-sm">⚡ Buscar rival</button>
            <span class="text-xs opacity-70">{data.live.searching > 0 ? `${data.live.searching} ${data.live.searching === 1 ? 'manager buscando' : 'managers buscando'} rival` : '6 min · el primero que entre'}</span>
          </form>
        </div>
        <div class="flex flex-wrap gap-3">
          <form method="POST" action="/directo?/create" class="flex items-center gap-2">
            <select name="min" class="select select-bordered select-sm" aria-label="Duración">
              <option value="4">4 min</option><option value="6">6 min</option><option value="10">10 min</option>
            </select>
            <button class="btn btn-error btn-sm">Crear sala</button>
          </form>
          <form method="GET" action="/directo" class="join">
            <input name="codigo" class="input input-bordered input-sm join-item w-28 uppercase" maxlength="6" placeholder="Código" aria-label="Código de sala" />
            <button class="btn btn-sm join-item">Unirme</button>
          </form>
        </div>
        {#if data.live.invites.length > 0}
          <ul class="space-y-1">
            {#each data.live.invites as inv (inv.id)}
              <li class="flex items-center gap-2 rounded-lg bg-base-100/40 px-3 py-2 text-sm">
                <span class="flex-1"><b>{inv.hostUser}</b> ({inv.hostClub}) te invita a un amistoso de {inv.lengthMinutes} min</span>
                <a class="btn btn-xs btn-accent" href="/directo/{inv.id}">Ver invitación</a>
              </li>
            {/each}
          </ul>
        {/if}
        {#if data.live.recent.length > 0}
          <ul class="text-sm space-y-0.5">
            {#each data.live.recent as m (m.id)}
              <li>
                <a class="link link-hover" href="/directo/{m.id}">{m.homeName} {m.homeScore ?? '-'}–{m.awayScore ?? '-'} {m.awayName}</a>
                {#if m.state === 'ready' || m.state === 'playing'}<span class="badge badge-xs badge-error">pendiente</span>{/if}
                {#if m.state === 'abandoned'}<span class="opacity-60">(abandono)</span>{/if}
              </li>
            {/each}
          </ul>
        {/if}
      </div>
    </section>

    <form method="GET" class="join w-full" role="search">
      <input class="input input-bordered join-item w-full" name="q" value={data.q} placeholder="Buscar club, manager o código" aria-label="Buscar" />
      <button class="btn join-item">Buscar</button>
    </form>
    {#if data.q}
      <section aria-labelledby="resultados">
        <h2 id="resultados" class="font-semibold mb-2">Resultados</h2>
        {#if data.results.length === 0}
          <p class="text-sm opacity-70">No hay carreras públicas que coincidan.</p>
        {:else}
          <ul class="space-y-1">
            {#each data.results as c (c.playthroughId)}
              <li>
                <a class="flex items-center gap-3 p-2 rounded hover:bg-base-200" href="/comunidad/{c.code}">
                  <ClubShield name={c.clubName} primaryColor={c.kitPrimary} secondaryColor={c.kitSecondary} size={28} />
                  <span class="font-medium">{c.clubName}</span>
                  <span class="text-xs opacity-60">{c.username} · {divisionLabel[c.division] ?? c.division} · ELO {c.elo}</span>
                </a>
              </li>
            {/each}
          </ul>
        {/if}
      </section>
    {/if}

    <div class="grid md:grid-cols-2 gap-4">
      <section class="card bg-base-200" aria-labelledby="sigo">
        <div class="card-body gap-2">
          <h2 id="sigo" class="card-title text-lg">Clubes de los que eres aficionado</h2>
          {#if data.followed.length === 0}
            <p class="text-sm opacity-70">Aún no sigues a ningún club. Busca uno o entra en el ranking.</p>
          {:else}
            <ul class="space-y-2">
              {#each data.followed as c (c.playthroughId)}
                <li class="flex items-center gap-2">
                  <ClubShield name={c.clubName} primaryColor={c.kitPrimary} secondaryColor={c.kitSecondary} size={28} />
                  <a class="link link-hover flex-1 min-w-0 truncate" href="/comunidad/{c.code}">{c.clubName}</a>
                  <span class="text-xs opacity-60" title="Días que has ido de visita">🎟 {c.visitDays}</span>
                  {#if c.visitedToday}
                    <span class="badge badge-success badge-sm">Visitado hoy</span>
                  {:else}
                    <form method="POST" action="?/visit" use:enhance>
                      <input type="hidden" name="code" value={c.code} />
                      <button class="btn btn-xs btn-primary">Visita diaria</button>
                    </form>
                  {/if}
                  <form method="POST" action="?/unfollow" use:enhance>
                    <input type="hidden" name="playthroughId" value={c.playthroughId} />
                    <button class="btn btn-xs btn-ghost" aria-label="Dejar de seguir a {c.clubName}">✕</button>
                  </form>
                </li>
              {/each}
            </ul>
          {/if}
        </div>
      </section>

      <section class="card bg-base-200" aria-labelledby="retos">
        <div class="card-body gap-2">
          <h2 id="retos" class="card-title text-lg">Tus retos</h2>
          <p class="text-xs opacity-70">Retas desde el perfil de un club (máx. {data.rules.perDay} al día). Juegas de visitante en su estadio.</p>
          {#if data.challenges.length === 0}
            <p class="text-sm opacity-70">Todavía no hay retos.</p>
          {:else}
            <ul class="space-y-1 text-sm">
              {#each data.challenges as r (r.id)}
                <li class="flex items-center gap-2">
                  <span class="badge badge-sm {r.sent ? 'badge-info' : 'badge-warning'}">{r.sent ? 'Retaste' : 'Te retó'}</span>
                  {#if !r.sent && r.completedAt && (!data.seenBefore || new Date(r.completedAt) > new Date(data.seenBefore))}<span class="badge badge-xs badge-accent">Nuevo</span>{/if}
                  <a class="link link-hover flex-1 min-w-0 truncate" href="/comunidad/reto/{r.id}">
                    {r.homeName} {r.homeScore ?? '-'}–{r.awayScore ?? '-'} {r.awayName}
                    {#if r.state === 'forfeit'}<span class="opacity-60">(abandono)</span>{/if}
                    {#if r.state === 'started'}<span class="opacity-60">(en juego)</span>{/if}
                  </a>
                  {#if r.myEloDelta != null}
                    <span class="font-mono {r.myEloDelta >= 0 ? 'text-success' : 'text-error'}">{r.myEloDelta >= 0 ? '+' : ''}{r.myEloDelta}</span>
                  {/if}
                  {#if !r.sent && r.rivalCode}
                    <a class="btn btn-xs" href="/comunidad/{r.rivalCode}">Devolver</a>
                  {/if}
                </li>
              {/each}
            </ul>
          {/if}
        </div>
      </section>
    </div>

    <section class="card bg-base-200" aria-labelledby="ranking">
      <div class="card-body gap-2">
        <h2 id="ranking" class="card-title text-lg">Ranking de retos</h2>
        {#if data.ranking.length === 0}
          <p class="text-sm opacity-70">Nadie ha hecho pública su carrera todavía. ¡Sé el primero!</p>
        {:else}
          <div class="overflow-x-auto">
            <table class="table table-sm">
              <thead><tr><th>#</th><th>Club</th><th class="hidden sm:table-cell">Manager</th><th class="hidden sm:table-cell">División</th><th class="text-right">ELO</th></tr></thead>
              <tbody>
                {#each data.ranking as c, i (c.playthroughId)}
                  <tr class={c.playthroughId === data.myPlaythroughId ? 'bg-primary/10 font-semibold' : ''}>
                    <td>{i + 1}</td>
                    <td>
                      <a class="flex items-center gap-2 link link-hover" href="/comunidad/{c.code}">
                        <ClubShield name={c.clubName} primaryColor={c.kitPrimary} secondaryColor={c.kitSecondary} size={22} />
                        {c.clubName}
                      </a>
                    </td>
                    <td class="hidden sm:table-cell">{c.username}</td>
                    <td class="hidden sm:table-cell">{divisionLabel[c.division] ?? c.division}</td>
                    <td class="text-right font-mono">{c.elo}</td>
                  </tr>
                {/each}
              </tbody>
            </table>
          </div>
        {/if}
      </div>
    </section>
  {/if}
</div>
