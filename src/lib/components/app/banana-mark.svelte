<script lang="ts">
	import { MARK } from '#lib/brand/mark.js';
	import { cn } from '#lib/utils.js';

	let { class: className }: { class?: string } = $props();
</script>

<!-- A banana as the C of a euro sign, its bars behind it, on an ink tile. Colours are tokens. -->
<svg viewBox="0 0 48 48" class={cn('size-8', className)} aria-hidden="true">
	<rect width="48" height="48" rx={MARK.tileRadius} class="fill-secondary" />
	<path
		d={MARK.bars}
		class="fill-none stroke-primary"
		stroke-width={MARK.stroke.bars}
		stroke-linecap="round"
	/>
	<path
		d={MARK.banana}
		class="fill-primary stroke-secondary"
		stroke-width={MARK.stroke.knockout}
		stroke-linejoin="round"
		paint-order="stroke"
	/>
	<path
		d={MARK.stem}
		class="fill-none stroke-primary"
		stroke-width={MARK.stroke.stem}
		stroke-linecap="round"
	/>
	<circle cx={MARK.nub[0]} cy={MARK.nub[1]} r={MARK.nubRadius} class="fill-secondary" />
</svg>
