<script lang="ts">
	import { m } from '#lib/i18n/index.svelte.js';
	import Money from '#lib/components/app/money.svelte';
	import SectionCard from '#lib/components/app/section-card.svelte';
	import type { Currency } from '#lib/currency.js';
	import { formatPrefs } from '#lib/format-prefs.svelte.js';
	import { formatPercent } from '#lib/format.js';
	import { CHART_COLORS, shareOf } from '#lib/groups/stats-view.js';
	import { formatMoney } from '#lib/money.js';
	import type { CategorySpending } from '#lib/totals.js';
	import StatBar from './stat-bar.svelte';

	let {
		categories,
		total,
		currency,
		onopen
	}: {
		categories: CategorySpending[];
		total: number;
		currency: Currency;
		onopen: (categoryKey: string) => void;
	} = $props();

	const largest = $derived(categories[0]?.total ?? 0);
</script>

<SectionCard
	title={m('StatsPage.categories.title')}
	description={m('StatsPage.categories.description')}
>
	<ul class="flex flex-col" data-testid="category-breakdown">
		{#each categories as category (category.key)}
			{@const share = formatPercent(shareOf(category.total, total), formatPrefs.formatLocale)}
			<li>
				<StatBar
					label={category.name}
					ratio={shareOf(category.total, largest)}
					color={CHART_COLORS[0]}
					onclick={() => onopen(category.key)}
					openLabel={m('StatsPage.categories.open', {
						name: category.name,
						amount: formatMoney(category.total, currency, formatPrefs.moneyOptions),
						share
					})}
				>
					{#snippet value()}
						<Money amount={category.total} {currency} />
						<span class="ms-1 text-muted-foreground">{share}</span>
					{/snippet}
				</StatBar>
			</li>
		{/each}
	</ul>
</SectionCard>
