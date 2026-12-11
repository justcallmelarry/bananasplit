<script lang="ts">
	import { Repeat, X } from '@lucide/svelte';
	import { page } from '$app/state';
	import ExpenseList from '#lib/components/expenses/expense-list.svelte';
	import ActiveUserBalance from '#lib/components/expenses/active-user-balance.svelte';
	import ExpensesSwitch from '#lib/components/groups/expenses-switch.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { getCurrencyFromGroup } from '#lib/currency.js';
	import { getGroupContext } from '#lib/groups/group-context.svelte.js';
	import { recurringPath, tabPath } from '#lib/groups/shell.js';
	import { repo } from '#lib/repo/index.js';

	const t = {
		filtered: (title: string) => `Showing the expenses made by ${title}`,
		unknown: 'a recurring expense',
		clear: 'Show all expenses',
		series: 'View recurring expense'
	};

	const context = getGroupContext();
	const store = $derived(context.store);
	const group = $derived(context.group);
	const currency = $derived(group ? getCurrencyFromGroup(group) : null);
	const active = $derived(context.activeParticipant);
	const balance = $derived(active ? (store.balances[active.id]?.total ?? 0) : null);

	const seriesId = $derived(page.url.searchParams.get('series'));
	const series = $derived(seriesId ? store.series.find((s) => s.id === seriesId) : undefined);
	const expenses = $derived(
		seriesId ? store.expenses.filter((expense) => expense.series === seriesId) : store.expenses
	);
	const seriesTitle = $derived(
		series
			? (store.expenses.find((e) => e.id === series.last_expense)?.title ?? t.unknown)
			: t.unknown
	);
	const activeSeries = $derived(store.series.filter((s) => s.status === 'active').length);
</script>

<svelte:head><title>Expenses · bananasplit</title></svelte:head>

{#if group && currency}
	<div class="flex flex-col gap-4">
		<ExpensesSwitch groupId={store.groupId} active="expenses" {activeSeries} />
		{#if seriesId}
			<div
				class="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card px-4 py-2.5"
				data-testid="series-filter"
			>
				<p class="flex items-center gap-2 text-sm">
					<Repeat class="size-4 text-automatic" aria-hidden="true" />
					{t.filtered(seriesTitle)}
				</p>
				<div class="flex gap-1">
					<Button
						variant="ghost"
						size="sm"
						href={`${recurringPath(store.groupId)}?series=${seriesId}`}
					>
						{t.series}
					</Button>
					<Button variant="ghost" size="sm" href={tabPath(store.groupId, 'expenses')}>
						<X />
						{t.clear}
					</Button>
				</div>
			</div>
		{:else if balance !== null && store.expenses.length > 0}
			<ActiveUserBalance total={balance} {currency} />
		{/if}
		<ExpenseList
			groupId={store.groupId}
			{expenses}
			participants={store.participants}
			documents={store.documents}
			categories={repo.groups.categories}
			{currency}
			activeParticipantId={active?.id}
			marks={store.marks}
			ready={store.ready}
		/>
	</div>
{/if}
