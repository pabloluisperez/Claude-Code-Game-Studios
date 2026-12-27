<!--
  Landing — public front page. Full-bleed (the root layout drops its
  container on "/"). Art: generated 16-bit illustrations + a real capture of
  the arcade match (static/landing/).
-->
<script lang="ts">
  import type { PageData } from './$types';
  import ClubShield from '$lib/components/club-shield.svelte';

  let { data }: { data: PageData } = $props();

  const features = [
    {
      img: '/landing/tactics.jpg',
      kicker: 'Mánager',
      title: 'Gestiona hasta el último detalle',
      text: 'Alineación, táctica, fichajes, cantera, empleados, abonos, patrocinadores, derechos de TV y obras del estadio. Cada decisión repercute en el resto del club.',
    },
    {
      img: '/landing/village.jpg',
      kicker: 'Carrera',
      title: 'Del campo de tierra a Primera',
      text: 'Empiezas en 3ª RFEF con un campo de tierra y cuatro aficionados. Asciende por toda la pirámide del fútbol español y convierte tu barrio en una ciudad de fútbol.',
    },
    {
      img: '/landing/fans.jpg',
      kicker: 'Comunidad',
      title: 'Tu afición, también online',
      text: 'Haz pública tu carrera: otros managers visitan tu club, se hacen aficionados con una visita diaria que te da dinero y llena tu grada, y te retan en tu estadio.',
    },
  ];

  const arcade = [
    ['🕹️', 'Control en 8 direcciones', 'Teclado o joystick táctil en el móvil.'],
    ['🎯', 'Pase al pie, al hueco y centro', 'El jugador que va a recibir se marca antes de pasar.'],
    ['⚡', 'Las cualidades se notan', 'Velocidad, regate, pase y tiro de cada jugador cambian el partido.'],
    ['🔁', 'Cambios y táctica en directo', 'Pausa, mete al suplente y pasa a 4-3-3 ofensivo.'],
  ] as const;

  const steps = [
    ['1', 'Crea tu club', 'Ponle nombre, ciudad y colores. En dos minutos estás compitiendo.'],
    ['2', 'Prepara la semana', 'Entrena, ficha y ajusta la táctica. Avanza a tu ritmo: nadie te espera ni te obliga.'],
    ['3', 'Juega o dirige', 'Salta al césped en modo arcade o dirígelo desde la banda. Tú decides cada jornada.'],
  ] as const;

  const divisionLabel: Record<string, string> = { first: 'Primera', second: 'Segunda', third: '1ª RFEF', fourth: '2ª RFEF', fifth: '3ª RFEF' };
</script>

<svelte:head>
  <title>Total Soccer Manager — mánager de fútbol y partidos arcade en el navegador</title>
  <meta name="description" content="Gestiona tu club desde 3ª RFEF hasta Primera y juega cada partido en modo arcade retro. Gratis, en el navegador y en el móvil." />
</svelte:head>

<div class="landing bg-[#0a0f1e] text-slate-100">
  <!-- ── Hero ─────────────────────────────────────────────────────────── -->
  <section class="relative isolate overflow-hidden min-h-[88vh] flex items-center">
    <img src="/landing/hero.jpg" alt="" class="pixel absolute inset-0 -z-10 h-full w-full object-cover" fetchpriority="high" />
    <div class="absolute inset-0 -z-10 bg-gradient-to-b from-[#0a0f1e]/70 via-[#0a0f1e]/40 to-[#0a0f1e]"></div>
    <div class="absolute inset-0 -z-10 scanlines"></div>
    <div class="absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_center,rgba(10,15,30,0.75)_0%,rgba(10,15,30,0.2)_55%,transparent_75%)]"></div>
    <div class="mx-auto max-w-6xl px-6 py-24 text-center">
      <p class="inline-block rounded-full border border-amber-300/40 bg-black/40 px-4 py-1 text-xs font-semibold uppercase tracking-[0.25em] text-amber-300">
        Mánager de fútbol + partidos arcade
      </p>
      <h1 class="title mt-6 text-5xl sm:text-7xl font-black uppercase leading-[0.95]">
        Total Soccer<br /><span class="text-amber-300">Manager</span>
      </h1>
      <p class="mx-auto mt-6 max-w-2xl text-lg sm:text-xl text-slate-100 [text-shadow:0_2px_8px_rgba(0,0,0,0.9)]">
        Lleva a tu club del campo de tierra a Primera. Gestiónalo como en los clásicos de PC y <b>salta al césped a jugar cada partido</b>.
      </p>
      <div class="mt-10 flex flex-wrap justify-center gap-3">
        {#if data.user}
          <a href="/dashboard" class="btn btn-lg border-0 bg-amber-400 text-slate-900 hover:bg-amber-300 shadow-[0_6px_0_#b45309]">Seguir jugando</a>
          <a href="/comunidad" class="btn btn-lg btn-outline text-slate-100 border-slate-300/60 hover:bg-white/10">Comunidad</a>
        {:else}
          <a href="/signup" class="btn btn-lg border-0 bg-amber-400 text-slate-900 hover:bg-amber-300 shadow-[0_6px_0_#b45309]">Crear mi club gratis</a>
          <a href="/login" class="btn btn-lg btn-outline text-slate-100 border-slate-300/60 hover:bg-white/10">Ya tengo cuenta</a>
        {/if}
      </div>
      <ul class="mt-8 flex flex-wrap justify-center gap-x-6 gap-y-2 text-sm text-slate-300">
        <li>✔ Gratis</li>
        <li>✔ Navegador y móvil</li>
        <li>✔ Sin descargas</li>
        <li>✔ A tu ritmo</li>
      </ul>
    </div>
  </section>

  <!-- ── Arcade ───────────────────────────────────────────────────────── -->
  <section class="mx-auto max-w-6xl px-6 py-20 grid lg:grid-cols-[1.25fr_1fr] gap-10 items-center">
    <div class="crt rounded-2xl p-2 sm:p-3">
      <img src="/landing/gameplay.jpg" alt="Captura real de un partido en modo arcade: vista cenital retro con jugadores, marcador y radar" class="pixel w-full rounded-lg" loading="lazy" width="1232" height="676" />
    </div>
    <div>
      <p class="kicker">Modo arcade</p>
      <h2 class="mt-2 text-3xl sm:text-4xl font-black">Cada partido, lo juegas tú</h2>
      <p class="mt-4 text-slate-300">
        Vista cenital al estilo de los 16 bits, con tu plantilla real, tu público y el césped de tu estadio. El resultado cuenta para la liga, y el
        servidor rehace el partido con tus pulsaciones para validarlo.
      </p>
      <ul class="mt-6 space-y-4">
        {#each arcade as [icon, t, d] (t)}
          <li class="flex gap-3">
            <span class="text-2xl" aria-hidden="true">{icon}</span>
            <div><p class="font-bold">{t}</p><p class="text-sm text-slate-400">{d}</p></div>
          </li>
        {/each}
      </ul>
    </div>
  </section>

  <!-- ── Features ─────────────────────────────────────────────────────── -->
  <section class="bg-[#0f1730] py-20">
    <div class="mx-auto max-w-6xl px-6">
      <h2 class="text-center text-3xl sm:text-4xl font-black">Un club entero en tus manos</h2>
      <div class="mt-12 grid md:grid-cols-3 gap-6">
        {#each features as f (f.title)}
          <article class="group overflow-hidden rounded-2xl bg-[#0a0f1e] ring-1 ring-white/10 transition hover:-translate-y-1 hover:ring-amber-300/50">
            <div class="aspect-[4/3] overflow-hidden">
              <img src={f.img} alt="" class="pixel h-full w-full object-cover transition duration-500 group-hover:scale-105" loading="lazy" />
            </div>
            <div class="p-6">
              <p class="kicker">{f.kicker}</p>
              <h3 class="mt-1 text-xl font-bold">{f.title}</h3>
              <p class="mt-2 text-sm text-slate-400">{f.text}</p>
            </div>
          </article>
        {/each}
      </div>
    </div>
  </section>

  <!-- ── How it works ─────────────────────────────────────────────────── -->
  <section class="mx-auto max-w-6xl px-6 py-20">
    <h2 class="text-center text-3xl sm:text-4xl font-black">Cómo se juega</h2>
    <ol class="mt-12 grid md:grid-cols-3 gap-6">
      {#each steps as [n, t, d] (n)}
        <li class="rounded-2xl bg-white/5 p-6 ring-1 ring-white/10">
          <span class="step">{n}</span>
          <h3 class="mt-4 text-lg font-bold">{t}</h3>
          <p class="mt-1 text-sm text-slate-400">{d}</p>
        </li>
      {/each}
    </ol>
  </section>

  <!-- ── Ranking teaser ───────────────────────────────────────────────── -->
  <section class="bg-[#0f1730] py-20">
    <div class="mx-auto max-w-3xl px-6">
      <div class="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p class="kicker">Ranking de retos</p>
          <h2 class="mt-1 text-3xl font-black">Los mejores managers</h2>
        </div>
        <a href="/ranking" class="btn btn-sm btn-outline text-slate-100 border-slate-300/60 hover:bg-white/10">Ver ranking completo</a>
      </div>
      {#if data.top.length === 0}
        <p class="mt-8 rounded-xl bg-white/5 p-6 text-center text-slate-300">Aún no hay nadie en el ranking. Crea tu club, hazlo público y sé el primero.</p>
      {:else}
        <ol class="mt-8 space-y-2">
          {#each data.top as c, i (c.code)}
            <li class="flex items-center gap-4 rounded-xl bg-white/5 px-4 py-3 ring-1 ring-white/10">
              <span class="w-8 text-center text-xl font-black {i === 0 ? 'text-amber-300' : i === 1 ? 'text-slate-300' : i === 2 ? 'text-orange-400' : 'text-slate-500'}">{i + 1}</span>
              <ClubShield name={c.clubName} primaryColor={c.kitPrimary} secondaryColor={c.kitSecondary} size={34} />
              <div class="min-w-0 flex-1">
                <p class="truncate font-bold">{c.clubName}</p>
                <p class="text-xs text-slate-400">{c.username} · {divisionLabel[c.division] ?? c.division}</p>
              </div>
              <span class="font-mono text-lg text-amber-300">{c.elo}</span>
            </li>
          {/each}
        </ol>
      {/if}
      {#if data.stats}
        <dl class="mt-10 grid grid-cols-3 gap-4 text-center">
          <div><dt class="text-xs uppercase tracking-wider text-slate-400">Carreras</dt><dd class="text-3xl font-black">{data.stats.careers.toLocaleString('es-ES')}</dd></div>
          <div><dt class="text-xs uppercase tracking-wider text-slate-400">Clubes públicos</dt><dd class="text-3xl font-black">{data.stats.publicCareers.toLocaleString('es-ES')}</dd></div>
          <div><dt class="text-xs uppercase tracking-wider text-slate-400">Retos jugados</dt><dd class="text-3xl font-black">{data.stats.challenges.toLocaleString('es-ES')}</dd></div>
        </dl>
      {/if}
    </div>
  </section>

  <!-- ── Final CTA ────────────────────────────────────────────────────── -->
  <section class="relative isolate overflow-hidden py-24 text-center">
    <img src="/landing/fans.jpg" alt="" class="pixel absolute inset-0 -z-10 h-full w-full object-cover opacity-40" loading="lazy" />
    <div class="absolute inset-0 -z-10 bg-gradient-to-t from-[#0a0f1e] via-[#0a0f1e]/60 to-[#0a0f1e]"></div>
    <h2 class="title text-4xl sm:text-5xl font-black uppercase">Tu afición te espera</h2>
    <p class="mt-4 text-slate-300">Crea tu club en dos minutos. Gratis.</p>
    <a href={data.user ? '/dashboard' : '/signup'} class="btn btn-lg mt-8 border-0 bg-amber-400 text-slate-900 hover:bg-amber-300 shadow-[0_6px_0_#b45309]">
      {data.user ? 'Seguir jugando' : 'Empezar ahora'}
    </a>
  </section>
</div>

<style>
  .pixel {
    image-rendering: pixelated;
  }
  .title {
    letter-spacing: -0.01em;
    text-shadow:
      0 4px 0 #1e3a8a,
      0 8px 24px rgba(0, 0, 0, 0.6);
  }
  .kicker {
    font-size: 0.75rem;
    font-weight: 700;
    letter-spacing: 0.2em;
    text-transform: uppercase;
    color: #fcd34d;
  }
  .scanlines {
    background: repeating-linear-gradient(to bottom, rgba(0, 0, 0, 0.18) 0 1px, transparent 1px 3px);
    pointer-events: none;
  }
  .crt {
    background: linear-gradient(145deg, #1f2937, #0b1222);
    box-shadow:
      0 0 0 1px rgba(255, 255, 255, 0.08),
      0 30px 60px -20px rgba(252, 211, 77, 0.25);
  }
  .step {
    display: inline-grid;
    place-items: center;
    width: 2.5rem;
    height: 2.5rem;
    border-radius: 0.5rem;
    background: #fbbf24;
    color: #0f172a;
    font-weight: 900;
    box-shadow: 0 4px 0 #b45309;
  }
  @media (prefers-reduced-motion: reduce) {
    .landing :global(*) {
      transition: none !important;
    }
  }
</style>
