<script lang="ts">
	import { BarChart } from 'layerchart';
	import { m } from '#lib/i18n/index.svelte.js';
	import SectionCard from '#lib/components/app/section-card.svelte';
	import { formatChartCurrency } from '#lib/chart-currency.js';
	import type { Currency } from '#lib/currency.js';
	import { formatPrefs } from '#lib/format-prefs.svelte.js';
	import { formatMonthKey, type StackedMonths } from '#lib/groups/stats-view.js';
	import type { MonthlySpendingGrouping } from '#lib/monthly-spending.js';
	import { formatMoney } from '#lib/money.js';
	import ChartTable from './chart-table.svelte';

	let {
		stacked,
		currency,
		grouping = $bindable(),
		onopen
	}: {
		stacked: StackedMonths;
		currency: Currency;
		grouping: MonthlySpendingGrouping;
		onopen: (month: string) => void;
	} = $props();

	const GROUPINGS = ['categoryGroup', 'category'] as const;

	const locale = $derived(formatPrefs.formatLocale);
	const rounded = (amount: number) =>
		formatChartCurrency({ amount, currency, roundAmounts: true, ...formatPrefs.moneyOptions });
	const exact = (amount: number) => formatMoney(amount, currency, formatPrefs.moneyOptions);
	const monthName = (key: string) => formatMonthKey(key, locale, 'long');

	const data = $derived(stacked.rows.map(({ month, values }) => ({ month, ...values })));
	const series = $derived(
		stacked.series.map(({ key, name, color }) => ({ key, label: name, value: key, color }))
	);
	const description = $derived(
		stacked.rows.length > 0
			? m('StatsPage.monthly.label', {
					from: monthName(stacked.rows[0].month),
					to: monthName(stacked.rows[stacked.rows.length - 1].month)
				})
			: ''
	);
</script>

<SectionCard title={m('StatsPage.monthly.title')} description={m('StatsPage.monthly.description')}>
	{#snippet actions()}
		<div role="group" aria-label={m('StatsPage.monthly.grouping')} class="flex gap-1">
			{#each GROUPINGS as option (option)}
				<button
					type="button"
					aria-pressed={grouping === option}
					class="rounded-md border px-2.5 py-1 text-xs font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-accent aria-pressed:text-accent-foreground"
					onclick={() => (grouping = option)}
				>
					{option === 'categoryGroup'
						? m('StatsPage.monthly.categoryGroup')
						: m('StatsPage.monthly.category')}
				</button>
			{/each}
		</div>
	{/snippet}
	<div class="h-64 w-full" role="img" aria-label={description} data-testid="monthly-spending">
		<BarChart
			{data}
			x="month"
			{series}
			seriesLayout="stack"
			legend={false}
			padding={{ left: 48, bottom: 24, top: 8, right: 8 }}
			onBarClick={(_, { data: row }) => onopen(row.month)}
			props={{
				xAxis: {
					format: (key: string) => formatMonthKey(key, locale),
					tickSpacing: 56
				},
				yAxis: { format: (amount: number) => rounded(amount), ticks: 4 },
				tooltip: {
					header: { format: (key: string) => monthName(key) },
					item: { format: (amount: number) => exact(amount) }
				},
				bars: { class: 'cursor-pointer' }
			}}
		/>
	</div>
	<ul class="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs" data-testid="monthly-legend">
		{#each stacked.series as entry (entry.key)}
			<li class="flex items-center gap-1.5">
				<span
					class="size-2.5 shrink-0 rounded-sm"
					style:background-color={entry.color}
					aria-hidden="true"
				></span>
				<span>{entry.name}</span>
			</li>
		{/each}
	</ul>
	<ChartTable
		headers={[
			m('StatsPage.monthly.month'),
			...stacked.series.map((entry) => entry.name),
			m('StatsPage.monthly.total')
		]}
		rows={stacked.rows.map((row) => ({
			key: row.month,
			label: monthName(row.month),
			openLabel: m('StatsPage.table.open', {
				name: monthName(row.month),
				amount: exact(row.total)
			}),
			cells: [
				...stacked.series.map((entry) => exact(row.values[entry.key] ?? 0)),
				exact(row.total)
			],
			onopen: () => onopen(row.month)
		}))}
	/>
</SectionCard>
