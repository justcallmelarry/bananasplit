<script lang="ts">
	import { m } from '#lib/i18n/index.svelte.js';
	import Money from '#lib/components/app/money.svelte';
	import SectionCard from '#lib/components/app/section-card.svelte';
	import StatTile from '#lib/components/app/stat-tile.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import type { Currency } from '#lib/currency.js';
	import { recurringPath } from '#lib/groups/shell.js';

	let {
		groupId,
		count,
		monthly,
		yearly,
		currency
	}: { groupId: string; count: number; monthly: number; yearly: number; currency: Currency } =
		$props();
</script>

<SectionCard
	title={m('StatsPage.recurring.title')}
	description={m('StatsPage.recurring.description')}
>
	<p class="mb-3 text-sm" data-testid="recurring-count">
		{m('StatsPage.recurring.count', { count })}
	</p>
	<div class="grid grid-cols-2 gap-3">
		<StatTile label={m('StatsPage.recurring.perMonth')}>
			{#snippet value()}<Money amount={monthly} {currency} />{/snippet}
		</StatTile>
		<StatTile label={m('StatsPage.recurring.perYear')}>
			{#snippet value()}<Money amount={yearly} {currency} />{/snippet}
		</StatTile>
	</div>
	<Button variant="outline" size="sm" class="mt-3" href={recurringPath(groupId)}>
		{m('StatsPage.recurring.manage')}
	</Button>
</SectionCard>
