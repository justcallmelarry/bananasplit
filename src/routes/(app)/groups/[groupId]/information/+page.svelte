<script lang="ts">
	import { Info } from '@lucide/svelte';
	import EmptyState from '#lib/components/app/empty-state.svelte';
	import LinkedText from '#lib/components/app/linked-text.svelte';
	import SectionCard from '#lib/components/app/section-card.svelte';
	import Shimmer from '#lib/components/app/shimmer.svelte';
	import RecurringSection from '#lib/components/groups/recurring-section.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { getGroupContext } from '#lib/groups/group-context.svelte.js';
	import { tabPath } from '#lib/groups/shell.js';
	import { m } from '#lib/i18n/index.svelte.js';

	const context = getGroupContext();
	const store = $derived(context.store);
	const information = $derived(context.group?.information ?? '');
</script>

<svelte:head><title>{m('PageTitle.information')}</title></svelte:head>

<div class="flex flex-col gap-8">
	{#if !store.ready}
		<Shimmer rows={3} class="h-14" />
	{:else if information.trim()}
		<SectionCard title={m('Information.title')}>
			<LinkedText text={information} />
		</SectionCard>
	{:else}
		<EmptyState
			title={m('InformationPage.emptyTitle')}
			description={m('InformationPage.emptyDescription')}
			icon={Info}
		>
			<Button variant="outline" href={tabPath(store.groupId, 'settings')}>
				{m('InformationPage.openSettings')}
			</Button>
		</EmptyState>
	{/if}
	<RecurringSection />
</div>
