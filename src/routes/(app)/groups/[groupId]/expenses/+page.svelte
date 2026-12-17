<script lang="ts">
	import { m } from '#lib/i18n/index.svelte.js';
	import { Repeat, X } from '@lucide/svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import DeletedExpenses from '#lib/components/expenses/deleted-expenses.svelte';
	import ExpenseList from '#lib/components/expenses/expense-list.svelte';
	import CreateFromReceiptButton from '#lib/components/expenses/create-from-receipt-button.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Tabs from '#lib/components/ui/tabs/index.js';
	import { config } from '#lib/config.svelte.js';
	import { connectivity } from '#lib/connectivity/connectivity.svelte.js';
	import { getCurrencyFromGroup } from '#lib/currency.js';
	import { getGroupContext } from '#lib/groups/group-context.svelte.js';
	import { deletedExpensesPath, seriesPath, tabPath } from '#lib/groups/shell.js';
	import { repo } from '#lib/repo/index.js';

	const context = getGroupContext();
	const store = $derived(context.store);
	const group = $derived(context.group);
	const currency = $derived(group ? getCurrencyFromGroup(group) : null);
	const active = $derived(context.activeParticipant);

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
	// The Deleted tab (bananasplit#177) is in the URL so that a deleted expense's page leads back to it.
	const view = $derived(
		!seriesId && page.url.searchParams.get('view') === 'deleted' ? 'deleted' : 'all'
	);
	const showViews = $derived(!seriesId && (store.deletedExpenses.length > 0 || view === 'deleted'));

	// Gated here too, so that no empty row adds a gap above the list.
	const showReceipt = $derived(
		!context.readOnly &&
			config.current.enableReceiptExtract &&
			config.current.enableExpenseDocuments
	);

	function selectView(value: string) {
		const path =
			value === 'deleted' ? deletedExpensesPath(store.groupId) : tabPath(store.groupId, 'expenses');
		void goto(path, { replace: true, reset: false });
	}

	$effect(() => {
		if (!store.ready) return;
		void repo.documentFiles?.sync(store.groupId, store.documents, connectivity.online);
	});
</script>

<svelte:head><title>{m('PageTitle.expenses')}</title></svelte:head>

{#snippet receipt()}
	<CreateFromReceiptButton groupId={store.groupId} />
{/snippet}

{#if group && currency}
	<div class="flex flex-col gap-4">
		{#if showViews}
			<Tabs.Root value={view} onValueChange={selectView} class="gap-4">
				<div class="flex flex-wrap items-center justify-between gap-2">
					<Tabs.List aria-label={m('ExpensesPage.views')}>
						<Tabs.Trigger value="all" data-testid="view-all">
							{m('ExpensesPage.viewAll')}
						</Tabs.Trigger>
						<Tabs.Trigger value="deleted" data-testid="view-deleted">
							{m('ExpensesPage.viewDeleted', { count: store.deletedExpenses.length })}
						</Tabs.Trigger>
					</Tabs.List>
					{#if showReceipt}{@render receipt()}{/if}
				</div>
				<Tabs.Content value="all">{@render list()}</Tabs.Content>
				<Tabs.Content value="deleted">
					<DeletedExpenses
						groupId={store.groupId}
						expenses={store.deletedExpenses}
						{currency}
						marks={store.marks}
						readOnly={context.readOnly}
						onRestore={(id) => store.restoreExpense(id)}
					/>
				</Tabs.Content>
			</Tabs.Root>
		{:else}
			{#if showReceipt}
				<div class="flex justify-end">{@render receipt()}</div>
			{/if}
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
						<Button variant="ghost" size="sm" href={seriesPath(store.groupId, seriesId)}>
							{m('ExpensesPage.series')}
						</Button>
						<Button variant="ghost" size="sm" href={tabPath(store.groupId, 'expenses')}>
							<X />
							{m('ExpensesPage.clear')}
						</Button>
					</div>
				</div>
			{/if}
			{@render list()}
		{/if}
	</div>
{/if}

{#snippet list()}
	{#if currency}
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
	{/if}
{/snippet}
