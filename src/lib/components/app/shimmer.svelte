<script lang="ts">
	import { m } from '#lib/i18n/index.svelte.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';

	/** Placeholder rows shown while a list loads. */
	let { rows = 3, class: className = 'h-16' }: { rows?: number; class?: string } = $props();
</script>

<div class="flex flex-col gap-2" role="status" aria-busy="true" aria-label={m('Common.loading')}>
	{#each { length: rows }, i (i)}
		<Skeleton class={className} />
	{/each}
</div>
