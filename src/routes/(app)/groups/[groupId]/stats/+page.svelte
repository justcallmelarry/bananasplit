<script lang="ts">
	import { m } from '#lib/i18n/index.svelte.js';
	import { ChartColumn, FunnelX, Plus } from '@lucide/svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import EmptyState from '#lib/components/app/empty-state.svelte';
	import Money from '#lib/components/app/money.svelte';
	import Shimmer from '#lib/components/app/shimmer.svelte';
	import StatTile from '#lib/components/app/stat-tile.svelte';
	import UnsyncedNote from '#lib/components/app/unsynced-note.svelte';
	import CategoryBreakdown from '#lib/components/stats/category-breakdown.svelte';
	import ExpensesDialog from '#lib/components/stats/expenses-dialog.svelte';
	import MonthlySpending from '#lib/components/stats/monthly-spending.svelte';
	import ParticipantSpending from '#lib/components/stats/participant-spending.svelte';
	import RecurringSpending from '#lib/components/stats/recurring-spending.svelte';
	import SpendingOverTime from '#lib/components/stats/spending-over-time.svelte';
	import StatsRangeSelector from '#lib/components/stats/stats-range-selector.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { getCurrencyFromGroup } from '#lib/currency.js';
	import { formatDateOnly, todayDateOnly } from '#lib/format.js';
	import { formatPrefs } from '#lib/format-prefs.svelte.js';
	import { getGroupContext } from '#lib/groups/group-context.svelte.js';
	import { buildRecurringRows, recurringCostSummary } from '#lib/groups/recurring-list.js';
	import {
		parseStatsRange,
		resolveStatsRange,
		statsRangeParams,
		type StatsRange
	} from '#lib/groups/stats-range.js';
	import { formatMonthKey, stackMonthlySpending, toStatsExpenses } from '#lib/groups/stats-view.js';
	import {
		applyMonthlySpendingView,
		getMonthlyCategorySpending,
		type MonthlySpendingGrouping
	} from '#lib/monthly-spending.js';
	import { repo } from '#lib/repo/index.js';
	import {
		filterExpensesByDateRange,
		getExpensesByCategory,
		getExpensesByMonth,
		getSpendingByCategory,
		getSpendingByParticipant,
		getSpendingOverTime,
		getSpendingSummary,
		getTotalActiveUserPaidFor,
		getTotalActiveUserShare,
		getTotalGroupSpending
	} from '#lib/totals.js';

	const context = getGroupContext();
	const store = $derived(context.store);
	const currency = $derived(context.group ? getCurrencyFromGroup(context.group) : null);
	const active = $derived(context.activeParticipant);
	const categories = $derived(repo.groups.categories);

	const today = $derived(todayDateOnly());
	const range = $derived(parseStatsRange(page.url.searchParams));
	const bounds = $derived(resolveStatsRange(range, today));

	const everything = $derived(toStatsExpenses(store.expenses, categories));
	const expenses = $derived(filterExpensesByDateRange(everything, bounds.from, bounds.to));
	const hasSpending = $derived(expenses.some((expense) => !expense.isReimbursement));

	const totalSpending = $derived(getTotalGroupSpending(expenses));
	const yourSpending = $derived(getTotalActiveUserPaidFor(active?.id ?? null, expenses));
	const yourShare = $derived(getTotalActiveUserShare(active?.id ?? null, expenses));
	const summary = $derived(getSpendingSummary(expenses));
	const byCategory = $derived(getSpendingByCategory(expenses));
	const byParticipant = $derived(getSpendingByParticipant(store.participants, expenses));
	const overTime = $derived(getSpendingOverTime(expenses));

	let grouping = $state<MonthlySpendingGrouping>('categoryGroup');
	const monthlyBase = $derived(
		getMonthlyCategorySpending(expenses, { grouping: 'category', today, ...bounds })
	);
	const stacked = $derived(
		stackMonthlySpending(
			applyMonthlySpendingView(monthlyBase, { grouping }),
			m('StatsPage.monthly.other')
		)
	);

	const recurring = $derived(
		recurringCostSummary(
			buildRecurringRows({
				series: store.series,
				expenses: store.expenses,
				participants: store.participants,
				today,
				unknownTitle: ''
			})
		)
	);

	function setRange(next: StatsRange) {
		if (next.preset === 'custom') {
			const firstDate = everything.map((expense) => expense.expenseDate).sort()[0];
			next = {
				preset: 'custom',
				from: next.from || bounds.from || firstDate || today,
				to: next.to || bounds.to || today
			};
		}
		const query = statsRangeParams(next).toString();
		goto(query ? `?${query}` : page.url.pathname, {
			replace: true,
			reset: false
		});
	}

	type Detail = { title: string; ids: Set<string> };
	let detail = $state<Detail | null>(null);
	let detailOpen = $state(false);
	const detailExpenses = $derived(
		detail ? store.expenses.filter((expense) => detail!.ids.has(expense.id)) : []
	);

	function openDetail(title: string, matching: readonly { id: string }[]) {
		detail = { title, ids: new Set(matching.map((expense) => expense.id)) };
		detailOpen = true;
	}

	function openCategory(key: string) {
		const name = byCategory.find((category) => category.key === key)?.name ?? '';
		openDetail(name, getExpensesByCategory(expenses, key));
	}

	function openMonth(month: string) {
		openDetail(
			formatMonthKey(month, formatPrefs.formatLocale, 'long'),
			getExpensesByMonth(expenses, month)
		);
	}

	const dateLabel = (date: string | null) =>
		date ? formatDateOnly(date, formatPrefs.formatLocale ?? 'en', { dateStyle: 'medium' }) : '';
</script>

<svelte:head><title>{m('PageTitle.stats')}</title></svelte:head>

{#if !store.ready || !currency}
	<Shimmer rows={4} class="h-24" />
{:else if everything.length === 0}
	<EmptyState
		title={m('StatsPage.empty.title')}
		description={m('StatsPage.empty.hint')}
		icon={ChartColumn}
	>
		{#if !context.readOnly}
			<Button href={`/groups/${store.groupId}/expenses/create`}>
				<Plus />
				{m('StatsPage.empty.add')}
			</Button>
		{/if}
	</EmptyState>
{:else}
	<div class="flex flex-col gap-6">
		<UnsyncedNote count={store.unsyncedCount} />
		<StatsRangeSelector {range} onchange={setRange} />

		{#if !hasSpending}
			<EmptyState
				title={m('StatsPage.noneInRange.title')}
				description={m('StatsPage.noneInRange.hint')}
				icon={FunnelX}
			/>
		{:else}
			<div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
				<StatTile label={m('StatsPage.totals.groupSpending')}>
					{#snippet value()}<Money amount={totalSpending} {currency} />{/snippet}
				</StatTile>
				{#if active}
					<StatTile
						label={m('StatsPage.totals.yourSpending')}
						hint={m('StatsPage.totals.yourSpendingHint')}
					>
						{#snippet value()}<Money amount={yourSpending} {currency} />{/snippet}
					</StatTile>
					<StatTile
						label={m('StatsPage.totals.yourShare')}
						hint={m('StatsPage.totals.yourShareHint')}
					>
						{#snippet value()}<Money amount={yourShare} {currency} />{/snippet}
					</StatTile>
				{/if}
			</div>

			<div class="grid grid-cols-2 gap-3 sm:grid-cols-3">
				<StatTile
					label={m('StatsPage.totals.expenses')}
					hint={summary.firstDate && summary.lastDate
						? `${dateLabel(summary.firstDate)} – ${dateLabel(summary.lastDate)}`
						: undefined}
				>
					{#snippet value()}{summary.expenseCount}{/snippet}
				</StatTile>
				<StatTile label={m('StatsPage.totals.average')}>
					{#snippet value()}<Money amount={summary.averageExpense} {currency} />{/snippet}
				</StatTile>
				{#if summary.largestExpense}
					<StatTile
						class="col-span-2 sm:col-span-1"
						label={m('StatsPage.totals.largest')}
						hint={summary.largestExpense.title}
					>
						{#snippet value()}<Money amount={summary.largestExpense!.amount} {currency} />{/snippet}
					</StatTile>
				{/if}
			</div>

			{#if byCategory.length > 0}
				<CategoryBreakdown
					categories={byCategory}
					total={totalSpending}
					{currency}
					onopen={openCategory}
				/>
			{/if}
			<ParticipantSpending participants={byParticipant} {currency} />
			<SpendingOverTime months={overTime} {currency} onopen={openMonth} />
			<MonthlySpending {stacked} {currency} bind:grouping onopen={openMonth} />
		{/if}

		{#if recurring.count > 0}
			<RecurringSpending
				groupId={store.groupId}
				count={recurring.count}
				monthly={recurring.monthly}
				yearly={recurring.yearly}
				{currency}
			/>
		{/if}
	</div>

	<ExpensesDialog
		bind:open={detailOpen}
		title={detail?.title ?? ''}
		expenses={detailExpenses}
		{categories}
		participants={store.participants}
		{currency}
		groupId={store.groupId}
		activeParticipantId={active?.id}
	/>
{/if}
