<script lang="ts">
	import { m } from '#lib/i18n/index.svelte.js';
	import { TriangleAlert } from '@lucide/svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import EmptyState from './empty-state.svelte';

	let { title, error, retry }: { title?: string; error?: unknown; retry?: () => void } = $props();

	const description = $derived(
		error instanceof Error ? error.message : typeof error === 'string' ? error : undefined
	);
</script>

<EmptyState title={title ?? m('Common.somethingWrong')} {description} icon={TriangleAlert}>
	{#if retry}
		<Button variant="outline" onclick={retry}>{m('Common.tryAgain')}</Button>
	{/if}
</EmptyState>
