<script lang="ts">
  import { enhance } from '$app/forms';
  import type { ActionData } from './$types';
  import AuthShell from '$lib/components/auth-shell.svelte';

  let { form }: { form: ActionData } = $props();
  let loading = $state(false);
</script>

<svelte:head>
  <title>Crear cuenta — Total Soccer Manager</title>
</svelte:head>

<AuthShell image="/landing/village.jpg" quote="Todo gran club empezó en un campo de tierra.">
  <h1 class="text-3xl font-black">Crea tu cuenta</h1>
  <p class="mt-1 text-sm text-slate-400">Gratis. Después eliges el nombre, la ciudad y los colores de tu club.</p>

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
      <span class="label-text text-slate-300 mb-1">Nombre de usuario</span>
      <input name="username" type="text" autocomplete="username" minlength="3" maxlength="32" pattern="[a-zA-Z0-9_\-]+" class="input input-bordered bg-white/5 border-white/15" required />
      <span class="mt-1 text-xs text-slate-500">3–32 caracteres: letras, números, _ o -. Lo verán otros managers.</span>
    </label>
    <label class="form-control">
      <span class="label-text text-slate-300 mb-1">Correo electrónico</span>
      <input name="email" type="email" autocomplete="email" class="input input-bordered bg-white/5 border-white/15" required />
    </label>
    <label class="form-control">
      <span class="label-text text-slate-300 mb-1">Contraseña</span>
      <input name="password" type="password" autocomplete="new-password" minlength="8" class="input input-bordered bg-white/5 border-white/15" required />
      <span class="mt-1 text-xs text-slate-500">Mínimo 8 caracteres.</span>
    </label>
    <button type="submit" class="btn w-full border-0 bg-amber-400 text-slate-900 hover:bg-amber-300 shadow-[0_4px_0_#b45309]" disabled={loading}>
      {loading ? 'Creando cuenta…' : 'Crear cuenta'}
    </button>
    <p class="text-xs text-slate-500">
      Al crear la cuenta aceptas los <a href="/terms" class="link">Términos</a> y la <a href="/privacy" class="link">Política de privacidad</a>.
    </p>
  </form>

  <p class="mt-6 text-center text-sm text-slate-400">
    ¿Ya tienes cuenta? <a href="/login" class="link text-amber-300">Entrar</a>
  </p>
</AuthShell>
