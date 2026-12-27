<!-- Split-screen shell for /login and /signup: pixel art on the left (desktop), form on the right. -->
<script lang="ts">
  import type { Snippet } from 'svelte';
  let { image, quote, children }: { image: string; quote: string; children: Snippet } = $props();
</script>

<div class="grid min-h-[calc(100dvh-7.5rem)] lg:grid-cols-2">
  <div class="relative hidden lg:block overflow-hidden">
    <img src={image} alt="" class="absolute inset-0 h-full w-full object-cover" style="image-rendering: pixelated" />
    <div class="absolute inset-0 bg-gradient-to-r from-transparent to-[#0a0f1e]"></div>
    <div class="absolute inset-0 bg-gradient-to-t from-[#0a0f1e] via-transparent to-transparent"></div>
    <p class="absolute bottom-10 left-10 right-24 text-2xl font-black leading-tight text-white drop-shadow-lg">{quote}</p>
  </div>
  <div class="flex flex-col items-center justify-center px-4 py-10">
    <div class="lg:hidden relative -mt-10 mb-8 h-40 w-[calc(100%+2rem)] overflow-hidden">
      <img src={image} alt="" class="h-full w-full object-cover" style="image-rendering: pixelated" />
      <div class="absolute inset-0 bg-gradient-to-b from-transparent to-[#0a0f1e]"></div>
    </div>
    <div class="w-full max-w-sm">
      {@render children()}
    </div>
  </div>
</div>
