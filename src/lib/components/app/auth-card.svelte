<script lang="ts">
	import type { Snippet } from 'svelte';
	import BananaMark from './banana-mark.svelte';

	/** The centred card used by every auth page (register, sign-in, verification, password reset). */
	let {
		title,
		description,
		children,
		footer
	}: { title: string; description?: string; children: Snippet; footer?: Snippet } = $props();
</script>

<div class="mx-auto flex w-full max-w-sm flex-col items-center py-6 sm:py-10">
	<BananaMark class="mb-4 size-12" />
	<div class="w-full rounded-xl border bg-card p-5 text-card-foreground sm:p-6">
		<h1 class="text-center text-2xl font-semibold">{title}</h1>
		{#if description}
			<p class="mt-1 text-center text-sm text-muted-foreground">{description}</p>
		{/if}
		<div class="mt-5">{@render children()}</div>
	</div>
	{#if footer}
		<div class="mt-4 text-center text-sm text-muted-foreground">{@render footer()}</div>
	{/if}
</div>
