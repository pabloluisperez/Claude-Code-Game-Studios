<script lang="ts">
  import type { PageData } from './$types';
  let { data }: { data: PageData } = $props();
</script>

<div class="mx-auto max-w-md space-y-3 text-center">
  <div class="alert alert-error">{data.error}</div>
  <a class="btn" href="/comunidad">Volver a Comunidad</a>
</div>
