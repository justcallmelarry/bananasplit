<script lang="ts">
	import { CircleDashed } from '@lucide/svelte';
	import { m } from '#lib/i18n/index.svelte.js';

	let { count }: { count: number } = $props();
</script>

{#if count > 0}
	<p
		class="flex items-center gap-2 rounded-xl border bg-card px-4 py-2.5 text-sm text-muted-foreground"
		data-testid="unsynced-note"
	>
		<CircleDashed class="size-4 shrink-0 text-pending" aria-hidden="true" />
		<span>{m('UnsyncedNote.text', { count })}</span>
	</p>
{/if}
