<script lang="ts">
  import { enhance } from '$app/forms';
  import type { ActionData } from './$types';
  import AuthShell from '$lib/components/auth-shell.svelte';

  let { form }: { form: ActionData } = $props();
  let loading = $state(false);
</script>

<svelte:head>
  <title>Entrar — Total Soccer Manager</title>
</svelte:head>

<AuthShell image="/landing/fans.jpg" quote="La grada te está esperando.">
  <h1 class="text-3xl font-black">Bienvenido de vuelta</h1>
  <p class="mt-1 text-sm text-slate-400">Tu club sigue donde lo dejaste.</p>

  {#if form?.error}
    <div role="alert" class="alert alert-error mt-4 text-sm"><span>{form.error}</span></div>
  {/if}

  <form
    method="POST"
    class="mt-6 space-y-4"
    use:enhance={() => {
      loading = true;
      return async ({ update }) => {
        loading = false;
        await update();
      };
    }}
  >
    <label class="form-control">
      <span class="label-text text-slate-300 mb-1">Correo electrónico</span>
      <input name="email" type="email" autocomplete="email" class="input input-bordered bg-white/5 border-white/15" required />
    </label>
    <label class="form-control">
      <span class="label-text text-slate-300 mb-1">Contraseña</span>
      <input name="password" type="password" autocomplete="current-password" class="input input-bordered bg-white/5 border-white/15" required />
    </label>
    <button type="submit" class="btn w-full border-0 bg-amber-400 text-slate-900 hover:bg-amber-300 shadow-[0_4px_0_#b45309]" disabled={loading}>
      {loading ? 'Entrando…' : 'Entrar'}
    </button>
  </form>

  <p class="mt-6 text-center text-sm text-slate-400">
    ¿Primera vez? <a href="/signup" class="link text-amber-300">Crea tu club gratis</a>
  </p>
</AuthShell>
