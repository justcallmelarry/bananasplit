<script lang="ts">
	import type { Snippet } from 'svelte';

	/** A labelled figure on the stats page. `value` is usually a `<Money>`. */
	let { label, hint, value }: { label: string; hint?: string; value: Snippet } = $props();
</script>

<div class="rounded-xl border bg-card p-4">
	<p class="text-sm text-muted-foreground">{label}</p>
	<p class="mt-1 text-2xl font-semibold tabular-nums">{@render value()}</p>
	{#if hint}<p class="mt-1 text-xs text-muted-foreground">{hint}</p>{/if}
</div>
