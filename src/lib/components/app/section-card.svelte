<script lang="ts">
	import type { Snippet } from 'svelte';
	import { cn } from '#lib/utils.js';

	/** A titled block on a page (settings sections, balances, stats). */
	let {
		title,
		description,
		actions,
		children,
		class: className
	}: {
		title?: string;
		description?: string;
		actions?: Snippet;
		children: Snippet;
		class?: string;
	} = $props();
</script>

<section class={cn('rounded-xl border bg-card p-4 text-card-foreground sm:p-5', className)}>
	{#if title || actions}
		<div class="mb-3 flex items-start gap-3">
			<div class="min-w-0 flex-1">
				{#if title}<h2 class="font-semibold">{title}</h2>{/if}
				{#if description}<p class="text-sm text-muted-foreground">{description}</p>{/if}
			</div>
			{@render actions?.()}
		</div>
	{/if}
	{@render children()}
</section>
