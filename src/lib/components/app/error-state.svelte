<script lang="ts">
	import { TriangleAlert } from '@lucide/svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import EmptyState from './empty-state.svelte';

	let {
		title = 'Something went wrong',
		error,
		retry
	}: { title?: string; error?: unknown; retry?: () => void } = $props();

	const description = $derived(
		error instanceof Error ? error.message : typeof error === 'string' ? error : undefined
	);
</script>

<EmptyState {title} {description} icon={TriangleAlert}>
	{#if retry}
		<Button variant="outline" onclick={retry}>Try again</Button>
	{/if}
</EmptyState>
