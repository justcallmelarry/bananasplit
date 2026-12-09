<script lang="ts">
	import { MARK } from '#lib/brand/mark.js';
	import { cn } from '#lib/utils.js';

	let { class: className }: { class?: string } = $props();
</script>

<!-- Two bananas forming an S, with a dollar sign's bars behind them. Colours are tokens. -->
<svg viewBox="0 0 48 48" class={cn('size-8', className)} aria-hidden="true">
	<path
		d={MARK.bars}
		class="fill-none stroke-foreground"
		stroke-width={MARK.stroke.bars}
		stroke-linecap="round"
	/>
	{#each MARK.bananas as d (d)}
		<path
			{d}
			class="fill-primary stroke-foreground"
			stroke-width={MARK.stroke.outline}
			stroke-linejoin="round"
		/>
	{/each}
	<path
		d={MARK.stems}
		class="fill-none stroke-foreground"
		stroke-width={MARK.stroke.stems}
		stroke-linecap="round"
	/>
	{#each MARK.nubs as [cx, cy] (cx)}
		<circle {cx} {cy} r={MARK.nubRadius} class="fill-foreground" />
	{/each}
</svg>
