<script lang="ts">
	import { BarChart } from 'layerchart';
	import { m } from '#lib/i18n/index.svelte.js';
	import SectionCard from '#lib/components/app/section-card.svelte';
	import { formatChartCurrency } from '#lib/chart-currency.js';
	import type { Currency } from '#lib/currency.js';
	import { formatPrefs } from '#lib/format-prefs.svelte.js';
	import { formatMonthKey } from '#lib/groups/stats-view.js';
	import { formatMoney } from '#lib/money.js';
	import type { MonthlySpending } from '#lib/totals.js';
	import ChartTable from './chart-table.svelte';

	let {
		months,
		currency,
		onopen
	}: {
		months: MonthlySpending[];
		currency: Currency;
		onopen: (month: string) => void;
	} = $props();

	const locale = $derived(formatPrefs.formatLocale);
	const rounded = (amount: number) =>
		formatChartCurrency({
			amount,
			currency,
			roundAmounts: true,
			...formatPrefs.moneyOptions
		});
	const exact = (amount: number) => formatMoney(amount, currency, formatPrefs.moneyOptions);
	const monthName = (key: string) => formatMonthKey(key, locale, 'long');

	const description = $derived(
		m('StatsPage.overTime.label', {
			from: monthName(months[0].month),
			to: monthName(months[months.length - 1].month)
		})
	);
</script>

<SectionCard
	title={m('StatsPage.overTime.title')}
	description={m('StatsPage.overTime.description')}
>
	<div class="h-64 w-full" role="img" aria-label={description} data-testid="spending-over-time">
		<BarChart
			data={months}
			x="month"
			series={[
				{
					key: 'total',
					label: m('StatsPage.overTime.total'),
					value: 'total',
					color: 'var(--chart-1)'
				}
			]}
			legend={false}
			padding={{ left: 48, bottom: 24, top: 8, right: 8 }}
			onBarClick={(_, { data }) => onopen(data.month)}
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
	<ChartTable
		headers={[m('StatsPage.overTime.month'), m('StatsPage.overTime.total')]}
		rows={months.map((entry) => ({
			key: entry.month,
			label: monthName(entry.month),
			openLabel: m('StatsPage.table.open', {
				name: monthName(entry.month),
				amount: exact(entry.total)
			}),
			cells: [exact(entry.total)],
			onopen: () => onopen(entry.month)
		}))}
	/>
</SectionCard>
