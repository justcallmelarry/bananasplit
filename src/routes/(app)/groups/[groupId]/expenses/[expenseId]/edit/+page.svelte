<script lang="ts">
	import { m } from '#lib/i18n/index.svelte.js';
	import { Repeat, TriangleAlert } from '@lucide/svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { toast } from 'svelte-sonner';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import NotFound from '#lib/components/app/not-found.svelte';
	import SectionCard from '#lib/components/app/section-card.svelte';
	import PageHeader from '#lib/components/app/page-header.svelte';
	import Shimmer from '#lib/components/app/shimmer.svelte';
	import ExpenseForm, { type ExpenseFormMeta } from '#lib/components/expenses/expense-form.svelte';
	import { getCurrencyFromGroup } from '#lib/currency.js';
	import { formatPrefs } from '#lib/format-prefs.svelte.js';
	import { isDeletedExpense } from '#lib/groups/deleted-expenses.js';
	import { draftFromExpense, splittingOptionsOf } from '#lib/groups/expense-draft.js';
	import { getGroupContext } from '#lib/groups/group-context.svelte.js';
	import { selectableParticipants } from '#lib/groups/group-settings.js';
	import { expensePath, seriesPath, tabPath } from '#lib/groups/shell.js';
	import { repo } from '#lib/repo/index.js';
	import type { ExpenseFormValues } from '#lib/schemas.js';

	const context = getGroupContext();
	const store = $derived(context.store);
	const group = $derived(context.group);
	const currency = $derived(group ? getCurrencyFromGroup(group) : null);
	const listHref = $derived(tabPath(store.groupId, 'expenses'));
	const found = $derived(store.expense(page.params.expenseId));
	// A deleted expense is frozen until it is restored (bananasplit#177).
	const deleted = $derived(found ? isDeletedExpense(found) : false);
	const expense = $derived(deleted ? undefined : found);
	// Opened by the pencil on the list, the form goes back there; otherwise to the expense's page
	const backHref = $derived(
		page.url.searchParams.get('from') === 'list' || !expense
			? listHref
			: expensePath(store.groupId, expense.id)
	);

	const series = $derived(
		expense?.series ? store.series.find((s) => s.id === expense.series) : undefined
	);
	const isLatest = $derived(series !== undefined && series.last_expense === expense?.id);

	// People the server refused the change for: they are left out of the form, so the split loses
	// them and the payer has to be chosen again.
	const gone = $derived(store.pendingMark(page.params.expenseId ?? '')?.gone ?? []);
	const goneIds = $derived(new Set(gone.map((p) => p.id)));
	const available = $derived(
		selectableParticipants(store.participants, expense).filter((p) => !goneIds.has(p.id))
	);
	const payerGone = $derived(expense ? goneIds.has(expense.paid_by) : false);

	const initial = $derived(
		expense && currency
			? draftFromExpense(
					expense,
					available,
					{ currency, formatLocale: formatPrefs.formatLocale },
					{
						documents: store.documents.filter((d) => d.expense === expense.id).map((d) => d.id),
						series
					}
				)
			: null
	);

	async function submit(values: ExpenseFormValues, meta: ExpenseFormMeta) {
		if (!expense) return;
		await store.updateExpense(expense.id, values, meta);
		if (values.saveDefaultSplittingOptions) {
			try {
				await repo.groups.savePrefs({
					group: store.groupId,
					default_splitting: splittingOptionsOf(values)
				});
			} catch {
				toast.warning(m('EditPage.defaultNotSaved'));
			}
		}
		toast.success(m('EditPage.saved'));
		await goto(backHref);
	}

	async function remove() {
		if (!expense) return;
		const id = expense.id;
		await store.deleteExpense(id);
		toast.success(m('EditPage.deleted'), {
			action: { label: m('ExpenseView.undo'), onClick: () => void store.restoreExpense(id) }
		});
		await goto(listHref);
	}
</script>

<svelte:head><title>{m('ExpenseForm.Expense.edit')} · bananasplit</title></svelte:head>

{#if found && deleted}
	<PageHeader title={m('ExpenseForm.Expense.edit')} back={expensePath(store.groupId, found.id)} />
	<SectionCard compact data-testid="deleted-locked">
		{m('EditPage.deletedLocked')}
		<a class="font-medium underline underline-offset-2" href={expensePath(store.groupId, found.id)}>
			{m('EditPage.viewDeleted')}
		</a>
	</SectionCard>
{:else if currency && expense && initial}
	<PageHeader title={m('ExpenseForm.Expense.edit')} back={backHref} />
	{#if series}
		<SectionCard compact class="mb-4" data-testid="series-note">
			<p class="flex flex-wrap items-center gap-x-2 gap-y-1">
				<Repeat class="size-4 shrink-0 text-automatic" aria-hidden="true" />
				<span class="min-w-0 flex-1">{isLatest ? m('EditPage.latest') : m('EditPage.older')}</span>
				<a
					class="font-medium underline underline-offset-2"
					href={seriesPath(store.groupId, series.id)}
				>
					{m('EditPage.manage')}
				</a>
			</p>
		</SectionCard>
	{/if}
	{#if gone.length}
		<Alert.Root class="mb-4" data-testid="gone-note">
			<TriangleAlert />
			<Alert.Title>{m('EditPage.goneTitle')}</Alert.Title>
			<Alert.Description>
				{m('EditPage.goneDescription', {
					count: gone.length,
					names: gone.map((p) => p.name || m('Errors.someone')).join(', '),
					payerGone: payerGone ? 'yes' : 'no'
				})}
			</Alert.Description>
		</Alert.Root>
	{/if}
	{#if context.readOnly}
		<SectionCard compact class="mb-4" data-testid="read-only-note">
			{m('GroupDeletion.editLocked')}
		</SectionCard>
	{/if}
	<fieldset disabled={context.readOnly} class="contents">
		{#key expense.id}
			<ExpenseForm
				{initial}
				expenseId={expense.id}
				groupId={store.groupId}
				documents={store.documents.filter((d) => d.expense === expense.id)}
				{currency}
				participants={available}
				categories={repo.groups.categories}
				hiddenCategories={group?.hidden_categories ?? []}
				history={store.expenses}
				suggestCategories={!store.prefs?.category_suggestions_off}
				showFrequentCategories={!store.prefs?.frequent_categories_off}
				submitLabel={m('Expenses.ActiveUserModal.save')}
				cancelHref={backHref}
				externalReference={expense.external_id
					? { source: expense.external_source, id: expense.external_id }
					: null}
				onsubmit={submit}
				ondelete={remove}
			/>
		{/key}
	</fieldset>
{:else if !store.ready}
	<Shimmer rows={4} class="h-14" />
{:else}
	<NotFound />
{/if}
