<script lang="ts">
	import { m } from '#lib/i18n/index.svelte.js';
	import { Repeat, X } from '@lucide/svelte';
	import { page } from '$app/state';
	import ExpenseList from '#lib/components/expenses/expense-list.svelte';
	import ActiveUserBalance from '#lib/components/expenses/active-user-balance.svelte';
	import CreateFromReceiptButton from '#lib/components/expenses/create-from-receipt-button.svelte';
	import ExportMenu from '#lib/components/expenses/export-menu.svelte';
	import ExpensesSwitch from '#lib/components/groups/expenses-switch.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { connectivity } from '#lib/connectivity/connectivity.svelte.js';
	import { getCurrencyFromGroup } from '#lib/currency.js';
	import { getGroupContext } from '#lib/groups/group-context.svelte.js';
	import { recurringPath, tabPath } from '#lib/groups/shell.js';
	import { repo } from '#lib/repo/index.js';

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
			? (store.expenses.find((e) => e.id === series.last_expense)?.title ??
					m('ExpensesPage.unknown'))
			: m('ExpensesPage.unknown')
	);
	const exportData = $derived(
		group
			? {
					group,
					participants: store.participants,
					categories: repo.groups.categories,
					expenses: store.expenses,
					series: store.series,
					activities: store.activities
				}
			: null
	);
	const activeSeries = $derived(store.series.filter((s) => s.status === 'active').length);

	$effect(() => {
		if (!store.ready) return;
		void repo.documentFiles?.sync(store.groupId, store.documents, connectivity.online);
	});
</script>

<svelte:head><title>{m('PageTitle.expenses')}</title></svelte:head>

{#if group && currency}
	<div class="flex flex-col gap-4">
		<div class="flex flex-wrap items-center justify-between gap-2">
			<ExpensesSwitch groupId={store.groupId} active="expenses" {activeSeries} />
			<div class="flex flex-wrap items-center gap-2">
				{#if !context.readOnly}<CreateFromReceiptButton groupId={store.groupId} />{/if}
				{#if exportData}<ExportMenu
						data={exportData}
						loadActivities={() => store.loadAllActivities()}
					/>{/if}
			</div>
		</div>
		{#if seriesId}
			<div
				class="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card px-4 py-2.5"
				data-testid="series-filter"
			>
				<p class="flex items-center gap-2 text-sm">
					<Repeat class="size-4 text-automatic" aria-hidden="true" />
					{m('ExpensesPage.filtered', { title: seriesTitle })}
				</p>
				<div class="flex gap-1">
					<Button
						variant="ghost"
						size="sm"
						href={`${recurringPath(store.groupId)}?series=${seriesId}`}
					>
						{m('ExpensesPage.series')}
					</Button>
					<Button variant="ghost" size="sm" href={tabPath(store.groupId, 'expenses')}>
						<X />
						{m('ExpensesPage.clear')}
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
			readOnly={context.readOnly}
		/>
	</div>
{/if}
