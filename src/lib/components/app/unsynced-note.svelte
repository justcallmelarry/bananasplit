<script lang="ts">
	import { CircleDashed } from '@lucide/svelte';
	import SectionCard from '#lib/components/app/section-card.svelte';
	import { m } from '#lib/i18n/index.svelte.js';

	let { count }: { count: number } = $props();
</script>

{#if count > 0}
	<SectionCard compact data-testid="unsynced-note">
		<p class="flex items-center gap-2 text-muted-foreground">
			<CircleDashed class="size-4 shrink-0 text-pending" aria-hidden="true" />
			<span>{m('UnsyncedNote.text', { count })}</span>
		</p>
	</SectionCard>
{/if}
