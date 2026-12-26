<!--
  /dev/arcade — self-contained demo of the arcade match (no DB calls here).
  Like the other /dev routes it is NOT auth-gated; disable /dev/* in production.
-->
<script lang="ts">
  import ArcadeMatch from '$lib/arcade/ArcadeMatch.svelte';
  import type { ArcadeConfig, ArcadeDifficulty, ArcadePlayerInput, ArcadeRole, ArcadeTeamInput } from '@smt/shared/sim/arcade/index';

  const ROLES: ArcadeRole[] = ['GK', 'DEF', 'DEF', 'DEF', 'DEF', 'MID', 'MID', 'MID', 'MID', 'FWD', 'FWD'];
  const NUMBERS = [1, 2, 4, 5, 3, 8, 6, 10, 7, 9, 11];

  function team(id: string, name: string, shortName: string, kitPrimary: string, kitSecondary: string, names: string[], q: number): ArcadeTeamInput {
    const players: ArcadePlayerInput[] = ROLES.map((role, i) => {
      // Spread per-role strengths so differences are visible in the HUD bars.
      const v = (b: number) => Math.max(20, Math.min(95, Math.round(b + ((i * 37) % 21) - 10)));
      const fwd = role === 'FWD', def = role === 'DEF', gk = role === 'GK';
      return {
        id: `${id}-${i}`, name: names[i]!, number: NUMBERS[i]!, role,
        skill: v(q), fitness: 92, morale: 65, form: 60 + ((i * 7) % 20),
        velocidad: v(q + (fwd ? 10 : def ? -6 : 0)), resistencia: v(q), agresividad: v(def ? 65 : 45), calidad: v(q),
        speed: v(q + (fwd ? 10 : def ? -6 : 0)),
        finishing: v(fwd ? q + 14 : q - 22),
        passing: v(role === 'MID' ? q + 12 : q - 6),
        dribbling: v(role === 'MID' || fwd ? q + 8 : q - 18),
        tackling: v(def ? q + 14 : q - 20),
        strength: v(def ? q + 8 : q - 4),
        vision: v(role === 'MID' ? q + 10 : q - 8),
        reflexes: v(gk ? q + 12 : q - 30),
        handling: v(gk ? q + 8 : q - 30),
        kicking: v(gk ? q + 4 : q - 20),
      };
    });
    // Bench: same profiles a little weaker, fresh legs.
    const benchIdx = [0, 3, 6, 8, 10];
    const bench = benchIdx.map((src, k) => ({
      ...players[src]!, id: `${id}-s${k}`, name: names[11 + k] ?? `Suplente ${k + 1}`, number: 12 + k,
      skill: players[src]!.skill - 6, calidad: players[src]!.calidad - 6, fitness: 100,
    }));
    return { clubId: id, name, shortName, kitPrimary, kitSecondary, formation: '4-4-2', players, bench };
  }

  const home = team('rdc', 'Real Deportivo Cantábrico', 'RDC', '#e11d48', '#ffffff',
    ['Iker Salvatierra', 'Pablo Mendizábal', 'Hugo Ferrán', 'Álvaro Cuesta', 'Marc Roselló', 'Sergio Ibáñez', 'Dani Peñalver', 'Julen Aranguren', 'Rubén Cadenas', 'Mario Bolaños', 'Adrián Quiroga', 'Unai Lekue', 'Borja Sáez', 'Kike Navas', 'Lucas Ortega', 'Asier Ibarra'], 74);
  const away = team('afl', 'Atlético Frontera', 'AFR', '#2563eb', '#facc15',
    ['Leo Marchena', 'Nacho Olmedo', 'Iván Carrasco', 'Gonzalo Pardo', 'Samu Echeverría', 'Pepe Valcárcel', 'Toni Zamora', 'Óscar Linares', 'Fran Delgado', 'Raúl Bermejo', 'Cris Villalba', 'Ander Goñi', 'Jon Mujika', 'Álex Prieto', 'Hugo Benítez', 'Rafa Soler'], 70);

  let difficulty = $state<ArcadeDifficulty>('normal');
  let halfMinutes = $state(2);
  let crowd = $state(0.95);
  let pitch = $state(0.95);
  let mowing = $state('bands');
  let run = $state(0);
  let result = $state<string | null>(null);

  const config = $derived<ArcadeConfig>({
    seed: `dev-arcade-${run}`, home, away, humanSide: 'home', difficulty, halfSeconds: halfMinutes * 60, ambience: { crowd, pitch, mowing },
  });
</script>

<svelte:head><title>Arcade (dev)</title></svelte:head>

<div class="flex h-[calc(100dvh-8rem)] flex-col gap-2 p-2">
  <div class="flex flex-wrap items-center gap-3">
    <label class="flex items-center gap-1 text-sm">Dificultad
      <select class="select select-bordered select-sm" bind:value={difficulty} onchange={() => run++}>
        <option value="facil">Fácil</option>
        <option value="normal">Normal</option>
        <option value="dificil">Difícil</option>
        <option value="leyenda">Leyenda</option>
      </select>
    </label>
    <label class="flex items-center gap-1 text-sm">Duración de la parte
      <select class="select select-bordered select-sm" bind:value={halfMinutes} onchange={() => run++}>
        <option value={2}>2 min</option><option value={3}>3 min</option><option value={5}>5 min</option>
      </select>
    </label>
    <label class="flex items-center gap-1 text-sm">Público
      <select class="select select-bordered select-sm" bind:value={crowd} onchange={() => run++}>
        <option value={0.95}>Lleno</option><option value={0.5}>Media entrada</option><option value={0.12}>Vacío</option>
      </select>
    </label>
    <label class="flex items-center gap-1 text-sm">Corte
      <select class="select select-bordered select-sm" bind:value={mowing} onchange={() => run++}>
        <option value="bands">Franjas</option><option value="wide">Franjas anchas</option><option value="lengthwise">Longitudinal</option>
        <option value="checks">Cuadros</option><option value="diagonal">Diagonal</option><option value="circles">Círculos</option>
      </select>
    </label>
    <label class="flex items-center gap-1 text-sm">Césped
      <select class="select select-bordered select-sm" bind:value={pitch} onchange={() => run++}>
        <option value={0.95}>Impecable</option><option value={0.6}>Normal</option><option value={0.35}>Castigado</option><option value={0.12}>Destrozado</option>
      </select>
    </label>
    <button type="button" class="btn btn-sm" onclick={() => { result = null; run++; }}>Reiniciar</button>
    {#if result}<span class="badge badge-success">{result}</span>{/if}
  </div>
  <div class="min-h-0 flex-1 overflow-hidden rounded-lg">
    {#key run}
      <ArcadeMatch {config} mode="play" onFinish={(r) => (result = `Final ${r.homeScore}-${r.awayScore} · log ${r.inputLog.length} bytes`)} onExit={() => { result = null; run++; }} />
    {/key}
  </div>
</div>
