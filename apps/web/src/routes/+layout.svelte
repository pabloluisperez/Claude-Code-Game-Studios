<!--
  Root layout — top bar + sidebar + main content slot.
  Mobile breakpoint: 768px (sidebar collapses to hamburger).

  Story: HUD-UI-001
  Control Manifest: 2026-05-19
-->
<script lang="ts">
  import '../app.css';
  import { page } from '$app/stores';
  import type { LayoutData } from './$types';
  import Sidebar from '$lib/components/sidebar.svelte';
  import Topbar from '$lib/components/topbar.svelte';
  import { matchLock } from '$lib/stores/match-lock';

  let { data, children }: { data: LayoutData; children: import('svelte').Snippet } = $props();

  let sidebarOpen = $state(false);
  // Nav is locked while a live match replay is running (Pablo 2026-05-30).
  const navLocked = $derived($matchLock);

  // Hide chrome on login/signup/landing
  const isAuthPage = $derived($page.url.pathname.startsWith('/login') || $page.url.pathname.startsWith('/signup'));
  const isLanding = $derived($page.url.pathname === '/');
  // The landing and auth pages always use the public (full-bleed) shell.
  const showChrome = $derived(data.user !== null && !isAuthPage && !isLanding);

  // Polish walkthrough fix (Pablo, post-Sprint-11): sidebar lives off the
  // active playthrough (Dashboard, Squad, Staff, etc. all assume one exists).
  // On /game (the playthrough selector) and any route reached without an
  // active playthrough, the sidebar has no anchor and clutters the UI.
  // Show chrome (topbar) but skip the side nav in that state.
  const showSidebar = $derived(
    data.activePlaythrough !== null &&
      !$page.url.pathname.startsWith('/game'),
  );

  function toggleSidebar() {
    sidebarOpen = !sidebarOpen;
  }
</script>

{#if showChrome}
  <div class="min-h-screen flex flex-col">
    <!-- a11y P2-1 (Sprint 12 task 12-3): skip-link al main content.
         Visualmente oculto hasta recibir focus; con Tab desde el inicio
         de la página se ve y permite saltar la navegación. -->
    <a href="#main-content" class="skip-link">Saltar al contenido</a>
    <!-- Pablo 2026-05-30: while a live match runs, lock the topbar nav so the
         user can't wander off mid-match (the match page's own "Saltar al final"
         / "Volver al dashboard" controls stay usable). `inert` disables all
         interaction + removes it from the a11y tree. -->
    <div inert={navLocked} class={navLocked ? 'opacity-40 transition-opacity' : 'transition-opacity'}>
    <Topbar
      user={data.user}
      week={data.activePlaythrough?.weekInSeason ?? 0}
      dateDisplay={data.activePlaythrough?.date?.display}
      dateDisplayLong={data.activePlaythrough?.date?.displayLong}
      balanceEurK={data.activePlaythrough?.balanceEurK ?? null}
      inboxUnread={data.badges?.inboxUnread ?? 0}
      showSidebarToggle={showSidebar}
      onToggleSidebar={toggleSidebar}
      isPreseason={data.activePlaythrough?.isPreseason ?? false}
      matchday={data.activePlaythrough?.matchday ?? null}
      seasonNumber={data.activePlaythrough?.seasonNumber ?? 1}
    />
    </div>
    <div class="flex flex-1">
      {#if showSidebar}
        <div inert={navLocked} class={navLocked ? 'opacity-40 transition-opacity' : 'transition-opacity'}>
        <Sidebar
          bind:open={sidebarOpen}
          badges={data.badges}
          clubInfo={data.activePlaythrough
            ? {
                name: data.activePlaythrough.clubName ?? '—',
                division: data.activePlaythrough.clubDivision ?? 'fifth',
                position: data.activePlaythrough.standingsPosition ?? null,
                record: data.activePlaythrough.standingsRecord ?? null,
                balanceEurK: data.activePlaythrough.balanceEurK ?? null,
                currentWeek: data.activePlaythrough.weekInSeason ?? data.activePlaythrough.currentWeek,
                seasonNumber: data.activePlaythrough.seasonNumber ?? 1,
                kitPrimaryColor: data.activePlaythrough.kitPrimaryColor,
                kitSecondaryColor: data.activePlaythrough.kitSecondaryColor,
              }
            : null}
        />
        </div>
      {/if}
      <!-- Pablo 2026-05-29: la columna principal coge todo el hueco (sin
           max-w-7xl/centrado) y menos padding vertical (menos scroll). -->
      <main id="main-content" class="flex-1 min-w-0 px-4 py-4">
        {@render children()}
      </main>
    </div>
    <footer class="footer footer-center bg-base-200 text-base-content/70 p-4 text-xs">
      <nav class="grid grid-flow-col gap-4">
        <a href="/terms" class="link link-hover">Términos de Servicio</a>
        <a href="/privacy" class="link link-hover">Privacidad</a>
      </nav>
    </footer>
  </div>
{:else}
  <a href="#main-content" class="skip-link">Saltar al contenido</a>
  <div class="min-h-screen flex flex-col bg-[#0a0f1e] text-slate-100">
    <nav class="sticky top-0 z-30 border-b border-white/10 bg-[#0a0f1e]/85 backdrop-blur" aria-label="Principal">
      <div class="mx-auto flex max-w-6xl items-center gap-2 px-4 py-2">
        <a href="/" class="flex items-center gap-2 font-black uppercase tracking-tight text-lg">
          <img src="/icons/icon-64.png" alt="" class="h-8 w-8" />
          <span class="hidden sm:inline">Total Soccer <span class="text-amber-300">Manager</span></span>
          <span class="sm:hidden">TS<span class="text-amber-300">M</span></span>
        </a>
        <div class="ml-auto flex items-center gap-1 sm:gap-2">
          <a href="/ranking" class="btn btn-ghost btn-sm text-slate-200 px-2 sm:px-3">Ranking</a>
          {#if data.user}
            <a href="/game" class="btn btn-sm border-0 bg-amber-400 text-slate-900 hover:bg-amber-300">Ir al juego</a>
            <form method="POST" action="/logout">
              <button class="btn btn-ghost btn-sm text-slate-300" type="submit">Salir</button>
            </form>
          {:else}
            <a href="/login" class="btn btn-ghost btn-sm text-slate-200 px-2 sm:px-3">Entrar</a>
            <a href="/signup" class="btn btn-sm border-0 bg-amber-400 text-slate-900 hover:bg-amber-300">Crear cuenta</a>
          {/if}
        </div>
      </div>
    </nav>
    <main id="main-content" class="flex-1 {isLanding || isAuthPage ? '' : 'container mx-auto px-4 py-8'}">
      {@render children()}
    </main>
    <footer class="border-t border-white/10 px-4 py-6 text-center text-xs text-slate-400">
      <nav class="flex justify-center gap-4">
        <a href="/ranking" class="link link-hover">Ranking</a>
        <a href="/terms" class="link link-hover">Términos de Servicio</a>
        <a href="/privacy" class="link link-hover">Privacidad</a>
      </nav>
      <p class="mt-2">Total Soccer Manager · Juego de fútbol por navegador</p>
    </footer>
  </div>
{/if}

<style>
  /* a11y P2-1: skip-link visualmente oculto hasta recibir focus.
     Standard sr-only pattern: posicionado fuera del viewport (top: -40px)
     y traído al foco con :focus-visible. */
  :global(.skip-link) {
    position: absolute;
    top: -40px;
    left: 0;
    background: hsl(var(--p));
    color: hsl(var(--pc));
    padding: 0.5rem 1rem;
    z-index: 100;
    text-decoration: none;
    font-weight: 600;
    border-radius: 0 0 0.5rem 0;
    transition: top 0.15s ease-out;
  }
  :global(.skip-link:focus),
  :global(.skip-link:focus-visible) {
    top: 0;
  }
</style>
