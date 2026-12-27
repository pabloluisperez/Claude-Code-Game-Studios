<!--
  ADR-034 mode choice for the user's fixture: play it (arcade) or manage it.
  Used on the match page and, for today's fixture, on the dashboard.
-->
<script lang="ts">
  let { fixtureId, homeName, awayName, arcadeStatus = 'none', heading = '⚽ Antes del pitido inicial', meta = '' }: {
    fixtureId: string;
    homeName: string;
    awayName: string;
    arcadeStatus?: 'none' | 'ready' | 'abandoned';
    heading?: string;
    meta?: string;
  } = $props();
</script>

<section class="card bg-base-200 shadow-lg border-2 border-primary">
  <div class="card-body gap-4">
    <div>
      <div class="text-xs uppercase tracking-wider text-primary font-bold">{heading}</div>
      <h2 class="text-2xl font-bold mt-1">{homeName} <span class="opacity-50">vs</span> {awayName}</h2>
      {#if meta}<p class="text-sm opacity-70">{meta}</p>{/if}
    </div>
    {#if arcadeStatus === 'abandoned'}
      <div class="alert alert-warning text-sm">
        Abandonaste el partido arcade a medias. No hay segunda oportunidad: el partido se resolverá en modo mánager.
      </div>
      <a class="btn btn-primary" href="/match/{fixtureId}?mode=manager&return=dashboard">📋 Resolver en modo mánager</a>
    {:else}
      <div class="grid md:grid-cols-2 gap-4">
        <form method="GET" action="/match/{fixtureId}/play" class="card bg-base-100 border border-base-300">
          <div class="card-body gap-3">
            <h3 class="card-title">🎮 Jugarlo tú</h3>
            <p class="text-sm opacity-70">Controla a tu equipo en tiempo real, estilo Sensible Soccer. Las cualidades de cada jugador cuentan: velocidad, regate, pase, tiro, entrada, reflejos.</p>
            <label class="form-control">
              <span class="label-text text-xs">Dificultad</span>
              <select name="dif" class="select select-bordered select-sm">
                <option value="facil">Fácil</option>
                <option value="normal" selected>Normal</option>
                <option value="dificil">Difícil</option>
                <option value="leyenda">Leyenda</option>
              </select>
            </label>
            <label class="form-control">
              <span class="label-text text-xs">Duración</span>
              <select name="min" class="select select-bordered select-sm">
                <option value="4">4 minutos</option>
                <option value="6" selected>6 minutos</option>
                <option value="10">10 minutos</option>
              </select>
            </label>
            <p class="text-[11px] opacity-60">Una sola oportunidad: si abandonas tras el saque inicial, el partido se simula.</p>
            <button class="btn btn-primary">🎮 Jugar partido</button>
          </div>
        </form>
        <div class="card bg-base-100 border border-base-300">
          <div class="card-body gap-3">
            <h3 class="card-title">📋 Dirigir desde el banquillo</h3>
            <p class="text-sm opacity-70">Modo mánager: el motor simula el partido y tú decides cambios e instrucciones en el descanso y en las ventanas de cambio.</p>
            <a class="btn btn-outline mt-auto" href="/match/{fixtureId}?mode=manager&return=dashboard">📋 Dirigir partido</a>
          </div>
        </div>
      </div>
    {/if}
  </div>
</section>
