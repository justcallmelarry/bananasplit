<script lang="ts">
	import type { Snippet } from 'svelte';
	import { cn } from '#lib/utils.js';

	/**
	 * One row of a list inside `<ul class="divide-y rounded-xl border bg-card">`: leading icon,
	 * title (with optional chips), subtitle and trailing content (usually an amount). With `href`
	 * the whole row is a link.
	 */
	let {
		title,
		subtitle,
		href,
		leading,
		chips,
		trailing
	}: {
		title: string;
		subtitle?: string;
		href?: string;
		leading?: Snippet;
		chips?: Snippet;
		trailing?: Snippet;
	} = $props();

	const rowClass = 'flex min-h-14 items-center gap-3 px-4 py-2.5';
</script>

{#snippet content()}
	{@render leading?.()}
	<div class="min-w-0 flex-1">
		<p class="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-medium">
			<span class="min-w-0 truncate">{title}</span>
			{@render chips?.()}
		</p>
		{#if subtitle}
			<p class="truncate text-sm text-muted-foreground">{subtitle}</p>
		{/if}
	</div>
	{@render trailing?.()}
{/snippet}

<li>
	{#if href}
		<a
			{href}
			class={cn(
				rowClass,
				'outline-none hover:bg-muted/60 focus-visible:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset'
			)}
		>
			{@render content()}
		</a>
	{:else}
		<div class={rowClass}>{@render content()}</div>
	{/if}
</li>
