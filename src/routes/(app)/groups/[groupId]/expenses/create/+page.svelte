<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { toast } from 'svelte-sonner';
	import ExpenseForm from '#lib/components/expenses/expense-form.svelte';
	import PageHeader from '#lib/components/app/page-header.svelte';
	import { getCurrencyFromGroup } from '#lib/currency.js';
	import { formatPrefs } from '#lib/format-prefs.svelte.js';
	import { draftFromExpense, newDraft, splittingOptionsOf } from '#lib/groups/expense-draft.js';
	import { getGroupContext } from '#lib/groups/group-context.svelte.js';
	import { isAlreadySaved, serverFieldErrors } from '#lib/groups/expense-save.js';
	import { newRecordId } from '#lib/records.js';
	import { repo } from '#lib/repo/index.js';
	import type { ExpenseFormValues } from '#lib/schemas.js';

	const t = {
		title: 'Add expense',
		save: 'Add expense',
		saved: 'Expense added',
		defaultNotSaved: 'The expense was added, but your default split could not be saved.'
	};

	const context = getGroupContext();
	const store = $derived(context.store);
	const group = $derived(context.group);
	const currency = $derived(group ? getCurrencyFromGroup(group) : null);
	const listHref = $derived(`/groups/${store.groupId}/expenses`);

	// The preview is seeded with this id and the server stores the expense under it.
	const expenseId = newRecordId();

	function today(): string {
		const now = new Date();
		const pad = (n: number) => String(n).padStart(2, '0');
		return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
	}

	const initial = $derived.by(() => {
		if (!currency) return null;
		const draftContext = { currency, formatLocale: formatPrefs.formatLocale };
		const source = store.expenses.find((e) => e.id === page.url.searchParams.get('duplicate'));
		if (source) {
			return draftFromExpense(source, store.participants, draftContext, { duplicate: true });
		}
		return newDraft({
			participants: store.participants,
			activeParticipantId: context.activeParticipant?.id,
			today: today(),
			defaults: store.prefs?.default_splitting,
			context: draftContext
		});
	});

	async function submit(values: ExpenseFormValues) {
		try {
			await store.createExpense(values, expenseId);
		} catch (err) {
			if (isAlreadySaved(err)) void store.refresh();
			else {
				const errors = serverFieldErrors(err);
				if (errors) return errors;
				throw err;
			}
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
</script>

<svelte:head><title>{t.title} · bananasplit</title></svelte:head>

{#if currency && initial}
	<PageHeader title={t.title} back={listHref} />
	<ExpenseForm
		{initial}
		{expenseId}
		{currency}
		participants={store.participants}
		categories={repo.groups.categories}
		submitLabel={t.save}
		cancelHref={listHref}
		onsubmit={submit}
	/>
{/if}
