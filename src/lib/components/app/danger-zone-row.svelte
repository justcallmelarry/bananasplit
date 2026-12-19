<script lang="ts">
	import type { Snippet } from 'svelte';

	/**
	 * One action of a `DangerZone`: its title, an optional short note, its button. `titleId` lets the
	 * short button label ("Delete") point at the title for screen readers.
	 */
	let {
		title,
		note,
		children
	}: { title: string; note?: string; children: Snippet<[{ titleId: string }]> } = $props();

	const titleId = $props.id();
</script>

<div class="col-span-2 grid grid-cols-subgrid items-center gap-x-3 py-3 first:pt-0 last:pb-0">
	<div class="min-w-0">
		<h3 id={titleId} class="font-medium">{title}</h3>
		{#if note}<p class="text-sm text-muted-foreground">{note}</p>{/if}
	</div>
	<!-- Through OnlineOnly's offline wrapper too, the button fills the shared column. -->
	<div class="grid *:w-full **:data-[slot=button]:w-full">{@render children({ titleId })}</div>
</div>
