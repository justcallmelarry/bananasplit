<script lang="ts">
	import type { Snippet } from 'svelte';
	import StatMeter from './stat-meter.svelte';

	/** A labelled figure with a bar under it; a button when `onclick` is given. */
	let {
		label,
		ratio,
		color,
		value,
		onclick,
		openLabel
	}: {
		label: string;
		ratio: number;
		color: string;
		value: Snippet;
		onclick?: () => void;
		/** The accessible name of the button, which has to carry the figures too. */
		openLabel?: string;
	} = $props();
</script>

{#snippet content()}
	<span class="flex items-baseline justify-between gap-3 text-sm">
		<span class="min-w-0 truncate font-medium">{label}</span>
		<span class="shrink-0 tabular-nums">{@render value()}</span>
	</span>
	<span class="mt-1.5 block"><StatMeter {ratio} {color} /></span>
{/snippet}

{#if onclick}
	<button
		type="button"
		{onclick}
		aria-label={openLabel}
		class="block w-full rounded-md py-1.5 text-start outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
	>
		{@render content()}
	</button>
{:else}
	<div class="py-1.5">{@render content()}</div>
{/if}
