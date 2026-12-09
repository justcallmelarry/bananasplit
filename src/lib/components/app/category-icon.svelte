<script lang="ts">
	import type { Component } from 'svelte';
	import { cn } from '#lib/utils.js';

	/** The round category badge on expense rows; the category-to-icon map comes with the list. */
	let { icon: Icon, class: className }: { icon: Component; class?: string } = $props();
</script>

<span
	class={cn(
		'grid size-9 shrink-0 place-items-center rounded-full bg-accent text-accent-foreground',
		className
	)}
	aria-hidden="true"
>
	<Icon class="size-4.5" strokeWidth={1.75} />
</span>
