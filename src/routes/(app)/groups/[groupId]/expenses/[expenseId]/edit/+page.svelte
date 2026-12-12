<script lang="ts">
	import { m } from '#lib/i18n/index.svelte.js';
	import { Repeat } from '@lucide/svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { toast } from 'svelte-sonner';
	import NotFound from '#lib/components/app/not-found.svelte';
	import PageHeader from '#lib/components/app/page-header.svelte';
	import Shimmer from '#lib/components/app/shimmer.svelte';
	import ExpenseForm, { type ExpenseFormMeta } from '#lib/components/expenses/expense-form.svelte';
	import { getCurrencyFromGroup } from '#lib/currency.js';
	import { formatPrefs } from '#lib/format-prefs.svelte.js';
	import { draftFromExpense, splittingOptionsOf } from '#lib/groups/expense-draft.js';
	import { getGroupContext } from '#lib/groups/group-context.svelte.js';
	import { recurringPath } from '#lib/groups/shell.js';
	import { repo } from '#lib/repo/index.js';
	import type { ExpenseFormValues } from '#lib/schemas.js';

	const context = getGroupContext();
	const store = $derived(context.store);
	const group = $derived(context.group);
	const currency = $derived(group ? getCurrencyFromGroup(group) : null);
	const listHref = $derived(`/groups/${store.groupId}/expenses`);
	const expense = $derived(store.expenses.find((e) => e.id === page.params.expenseId));

	const series = $derived(
		expense?.series ? store.series.find((s) => s.id === expense.series) : undefined
	);
	const isLatest = $derived(series !== undefined && series.last_expense === expense?.id);

	const initial = $derived(
		expense && currency
			? draftFromExpense(
					expense,
					store.participants,
					{ currency, formatLocale: formatPrefs.formatLocale },
					{
						documents: store.documents.filter((d) => d.expense === expense.id).map((d) => d.id)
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
		await goto(listHref);
	}

	async function remove() {
		if (!expense) return;
		await store.deleteExpense(expense.id);
		toast.success(m('EditPage.deleted'));
		await goto(listHref);
	}
</script>

<svelte:head><title>{m('ExpenseForm.Expense.edit')} · bananasplit</title></svelte:head>

{#if currency && expense && initial}
	<PageHeader title={m('ExpenseForm.Expense.edit')} back={listHref} />
	{#if series}
		<p
			class="mb-4 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border bg-card px-4 py-2.5 text-sm"
			data-testid="series-note"
		>
			<Repeat class="size-4 shrink-0 text-automatic" aria-hidden="true" />
			<span class="min-w-0 flex-1">{isLatest ? m('EditPage.latest') : m('EditPage.older')}</span>
			<a
				class="font-medium underline underline-offset-2"
				href={`${recurringPath(store.groupId)}?series=${series.id}`}
			>
				{m('EditPage.manage')}
			</a>
		</p>
	{/if}
	{#if context.readOnly}
		<p class="mb-4 rounded-xl border bg-card px-4 py-2.5 text-sm" data-testid="read-only-note">
			{m('GroupDeletion.editLocked')}
		</p>
	{/if}
	<fieldset disabled={context.readOnly} class="contents">
		{#key expense.id}
			<ExpenseForm
				{initial}
				expenseId={expense.id}
				groupId={store.groupId}
				documents={store.documents.filter((d) => d.expense === expense.id)}
				{currency}
				participants={store.participants}
				categories={repo.groups.categories}
				history={store.expenses}
				submitLabel={m('Expenses.ActiveUserModal.save')}
				cancelHref={listHref}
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
