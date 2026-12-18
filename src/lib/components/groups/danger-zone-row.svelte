<script lang="ts">
	import type { Snippet } from 'svelte';

	/** One action of the settings danger zone: its title, an optional short note, its button. */
	let { title, note, children }: { title: string; note?: string; children: Snippet } = $props();
</script>

<div class="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
	<div class="min-w-0">
		<h3 class="font-medium">{title}</h3>
		{#if note}<p class="text-sm text-muted-foreground">{note}</p>{/if}
	</div>
	<div class="shrink-0">{@render children()}</div>
</div>
