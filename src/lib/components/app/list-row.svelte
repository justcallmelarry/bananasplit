<script lang="ts">
	import type { Snippet } from 'svelte';
	import { cn } from '#lib/utils.js';

	/**
	 * One row of a list inside `<ul class="divide-y rounded-xl border bg-card">`: leading icon,
	 * title (with optional chips), subtitle, an optional `detail` line below it and trailing content
	 * (usually an amount). With `href` the whole row is a link; `action` sits beside the link, since
	 * a button cannot live inside one.
	 */
	let {
		title,
		subtitle,
		titleClass,
		titleId,
		href,
		leading,
		chips,
		detail,
		trailing,
		action,
		id,
		class: className
	}: {
		title: string;
		subtitle?: string;
		/** Extra classes for the title, e.g. `italic`. */
		titleClass?: string;
		/** Lets an `action` name the row it belongs to through `aria-describedby`. */
		titleId?: string;
		href?: string;
		leading?: Snippet;
		chips?: Snippet;
		detail?: Snippet;
		trailing?: Snippet;
		action?: Snippet;
		id?: string;
		class?: string;
	} = $props();

	const rowClass = 'flex min-h-14 items-center gap-3 px-4 py-2.5';
</script>

{#snippet content()}
	{@render leading?.()}
	<div class="min-w-0 flex-1">
		<p class="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-medium">
			<span id={titleId} class={cn('min-w-0 truncate', titleClass)}>{title}</span>
			{@render chips?.()}
		</p>
		{#if subtitle}
			<p class="truncate text-sm text-muted-foreground">{subtitle}</p>
		{/if}
		{@render detail?.()}
	</div>
	{@render trailing?.()}
{/snippet}

<li {id} class={cn(action && 'flex items-stretch', className)}>
	{#if href}
		<a
			{href}
			class={cn(
				rowClass,
				action && 'min-w-0 flex-1 pe-1',
				'outline-none hover:bg-muted/60 focus-visible:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset'
			)}
		>
			{@render content()}
		</a>
		{@render action?.()}
	{:else}
		<div class={rowClass}>{@render content()}</div>
	{/if}
</li>
