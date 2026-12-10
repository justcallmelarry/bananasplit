<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { toast } from 'svelte-sonner';
	import NotFound from '#lib/components/app/not-found.svelte';
	import PageHeader from '#lib/components/app/page-header.svelte';
	import Shimmer from '#lib/components/app/shimmer.svelte';
	import ExpenseForm from '#lib/components/expenses/expense-form.svelte';
	import { getCurrencyFromGroup } from '#lib/currency.js';
	import { formatPrefs } from '#lib/format-prefs.svelte.js';
	import { draftFromExpense, splittingOptionsOf } from '#lib/groups/expense-draft.js';
	import { serverFieldErrors } from '#lib/groups/expense-save.js';
	import { getGroupContext } from '#lib/groups/group-context.svelte.js';
	import { repo } from '#lib/repo/index.js';
	import type { ExpenseFormValues } from '#lib/schemas.js';

	const t = {
		title: 'Edit expense',
		save: 'Save changes',
		saved: 'Expense saved',
		deleted: 'Expense deleted',
		defaultNotSaved: 'The expense was saved, but your default split could not be saved.'
	};

	const context = getGroupContext();
	const store = $derived(context.store);
	const group = $derived(context.group);
	const currency = $derived(group ? getCurrencyFromGroup(group) : null);
	const listHref = $derived(`/groups/${store.groupId}/expenses`);
	const expense = $derived(store.expenses.find((e) => e.id === page.params.expenseId));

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

	async function submit(values: ExpenseFormValues) {
		if (!expense) return;
		try {
			await store.updateExpense(expense.id, values);
		} catch (err) {
			const errors = serverFieldErrors(err);
			if (errors) return errors;
			throw err;
		}
		if (values.saveDefaultSplittingOptions) {
			try {
				await repo.groups.savePrefs({
					group: store.groupId,
					default_splitting: splittingOptionsOf(values)
				});
			} catch {
				toast.warning(t.defaultNotSaved);
			}
		}
		toast.success(t.saved);
		await goto(listHref);
	}

	async function remove() {
		if (!expense) return;
		await store.deleteExpense(expense.id);
		toast.success(t.deleted);
		await goto(listHref);
	}
</script>

<svelte:head><title>{t.title} · bananasplit</title></svelte:head>

{#if currency && expense && initial}
	<PageHeader title={t.title} back={listHref} />
	{#key expense.id}
		<ExpenseForm
			{initial}
			expenseId={expense.id}
			{currency}
			participants={store.participants}
			categories={repo.groups.categories}
			submitLabel={t.save}
			cancelHref={listHref}
			externalReference={expense.external_id
				? { source: expense.external_source, id: expense.external_id }
				: null}
			onsubmit={submit}
			ondelete={remove}
		/>
	{/key}
{:else if !store.ready}
	<Shimmer rows={4} class="h-14" />
{:else}
	<NotFound />
{/if}
