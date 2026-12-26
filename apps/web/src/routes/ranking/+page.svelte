<!-- /ranking — public leaderboards (ADR-035). -->
<script lang="ts">
  import type { PageData } from './$types';
  import ClubShield from '$lib/components/club-shield.svelte';

  let { data }: { data: PageData } = $props();
  const tabs = [
    { id: 'elo', label: 'Retos (ELO)', unit: 'ELO', help: 'Sube ganando retos fantasma en el estadio de otros managers.' },
    { id: 'masa', label: 'Masa social', unit: 'socios', help: 'Aficionados del club en su carrera: crece con los resultados, el estadio y las visitas.' },
    { id: 'online', label: 'Aficionados online', unit: 'aficionados', help: 'Managers que siguen al club y lo visitan cada día.' },
  ] as const;
  const current = $derived(tabs.find((t) => t.id === data.tab)!);
  const divisionLabel: Record<string, string> = { first: 'Primera', second: 'Segunda', third: '1ª RFEF', fourth: '2ª RFEF', fifth: '3ª RFEF' };
  const medal = ['🥇', '🥈', '🥉'];
</script>

<svelte:head><title>Ranking — Total Soccer Manager</title></svelte:head>

<div class="mx-auto max-w-4xl space-y-6">
  <header class="text-center">
    <h1 class="text-4xl font-black">🏆 Ranking</h1>
    <p class="mt-2 opacity-70">Solo aparecen las carreras que sus managers han hecho públicas.</p>
  </header>

  <div role="tablist" class="tabs tabs-boxed justify-center">
    {#each tabs as t (t.id)}
      <a role="tab" href="?tab={t.id}" class="tab {data.tab === t.id ? 'tab-active' : ''}" aria-selected={data.tab === t.id}>{t.label}</a>
    {/each}
  </div>
  <p class="text-center text-sm opacity-70">{current.help}</p>

  {#if data.rows.length === 0}
    <div class="rounded-2xl bg-base-content/5 p-10 text-center">
      <p class="text-lg font-semibold">Todavía no hay clubes públicos.</p>
      <p class="mt-1 opacity-70">Crea tu club, hazlo público desde Comunidad y estrena el ranking.</p>
      <a href="/signup" class="btn btn-primary mt-4">Crear mi club</a>
    </div>
  {:else}
    <ol class="space-y-2">
      {#each data.rows as c, i (c.code)}
        <li>
          <a href="/comunidad/{c.code}" class="flex items-center gap-4 rounded-xl px-4 py-3 ring-1 ring-base-content/10 transition hover:ring-amber-400/60 {i < 3 ? 'bg-amber-400/10' : 'bg-base-content/5'}">
            <span class="w-9 text-center text-xl font-black">{i < 3 ? medal[i] : i + 1}</span>
            <ClubShield name={c.clubName} primaryColor={c.kitPrimary} secondaryColor={c.kitSecondary} size={38} />
            <span class="min-w-0 flex-1">
              <span class="block truncate font-bold">{c.clubName}</span>
              <span class="block truncate text-xs opacity-60">{c.username} · {c.city} · {divisionLabel[c.division] ?? c.division}</span>
            </span>
            <span class="text-right">
              <span class="block font-mono text-xl font-bold">{c.value.toLocaleString('es-ES')}</span>
              <span class="block text-[10px] uppercase tracking-wider opacity-60">{current.unit}</span>
            </span>
          </a>
        </li>
      {/each}
    </ol>
  {/if}
</div>
