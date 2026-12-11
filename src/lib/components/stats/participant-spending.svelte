<script lang="ts">
	import { m } from '#lib/i18n/index.svelte.js';
	import Money from '#lib/components/app/money.svelte';
	import SectionCard from '#lib/components/app/section-card.svelte';
	import type { Currency } from '#lib/currency.js';
	import { CHART_COLORS, shareOf } from '#lib/groups/stats-view.js';
	import type { ParticipantSpending } from '#lib/totals.js';
	import StatBar from './stat-bar.svelte';

	let { participants, currency }: { participants: ParticipantSpending[]; currency: Currency } =
		$props();

	const largest = $derived(
		Math.max(0, ...participants.flatMap((entry) => [entry.paid, entry.share]))
	);
</script>

<SectionCard
	title={m('StatsPage.participants.title')}
	description={m('StatsPage.participants.description')}
>
	<ul class="flex flex-col gap-4" data-testid="participant-spending">
		{#each participants as entry (entry.participantId)}
			<li>
				<p class="flex items-baseline justify-between gap-3 text-sm">
					<span class="min-w-0 truncate font-medium">{entry.name}</span>
					<span class="shrink-0 text-xs text-muted-foreground">
						{m('StatsPage.participants.paidCount', { count: entry.paidCount })}
					</span>
				</p>
				<StatBar
					label={m('StatsPage.participants.paid')}
					ratio={shareOf(entry.paid, largest)}
					color={CHART_COLORS[0]}
				>
					{#snippet value()}<Money amount={entry.paid} {currency} />{/snippet}
				</StatBar>
				<StatBar
					label={m('StatsPage.participants.share')}
					ratio={shareOf(entry.share, largest)}
					color={CHART_COLORS[2]}
				>
					{#snippet value()}<Money amount={entry.share} {currency} />{/snippet}
				</StatBar>
			</li>
		{/each}
	</ul>
</SectionCard>
