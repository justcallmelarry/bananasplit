<script lang="ts">
	import type { Snippet } from 'svelte';
	import { cn } from '#lib/utils.js';

	/** A labelled figure on the stats page. `value` is usually a `<Money>`. */
	let {
		label,
		hint,
		value,
		class: className
	}: { label: string; hint?: string; value: Snippet; class?: string } = $props();
</script>

<div class={cn('min-w-0 rounded-xl border bg-card p-4', className)}>
	<p class="text-sm text-muted-foreground">{label}</p>
	<p class="mt-1 text-xl font-semibold tabular-nums sm:text-2xl">{@render value()}</p>
	{#if hint}<p class="mt-1 truncate text-xs text-muted-foreground">{hint}</p>{/if}
</div>
