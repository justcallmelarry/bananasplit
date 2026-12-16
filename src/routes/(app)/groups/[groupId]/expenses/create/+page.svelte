<script lang="ts">
	import { m } from '#lib/i18n/index.svelte.js';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { toast } from 'svelte-sonner';
	import { getDocument, type UploadedDocument } from '#lib/api/documents.js';
	import ExpenseForm, { type ExpenseFormMeta } from '#lib/components/expenses/expense-form.svelte';
	import PageHeader from '#lib/components/app/page-header.svelte';
	import Shimmer from '#lib/components/app/shimmer.svelte';
	import { getCurrencyFromGroup } from '#lib/currency.js';
	import { todayDateOnly } from '#lib/format.js';
	import { formatPrefs } from '#lib/format-prefs.svelte.js';
	import { reimbursementFromQuery } from '#lib/groups/balances-view.js';
	import {
		draftFromExpense,
		newDraft,
		receiptDraft,
		reimbursementDraft,
		splittingOptionsOf
	} from '#lib/groups/expense-draft.js';
	import { visibleCategories } from '#lib/groups/category-visibility.js';
	import { getGroupContext } from '#lib/groups/group-context.svelte.js';
	import { selectableParticipants } from '#lib/groups/group-settings.js';
	import { receiptFromQuery } from '#lib/documents/receipt.js';
	import { newRecordId } from '#lib/records.js';
	import { repo } from '#lib/repo/index.js';
	import type { ExpenseFormValues } from '#lib/schemas.js';

	const context = getGroupContext();
	const store = $derived(context.store);
	const group = $derived(context.group);
	const currency = $derived(group ? getCurrencyFromGroup(group) : null);
	const listHref = $derived(`/groups/${store.groupId}/expenses`);

	// The preview is seeded with this id and the server stores the expense under it.
	const expenseId = newRecordId();

	// A receipt reading arrives in the URL; its picture is looked up first so the form shows it.
	const hiddenCategories = $derived(group?.hidden_categories ?? []);
	const receipt = $derived(
		receiptFromQuery(
			page.url.searchParams,
			new Set(visibleCategories(repo.groups.categories, hiddenCategories).map((c) => c.id))
		)
	);
	const receiptDocumentId = $derived(receipt?.documentId ?? null);
	let receiptPicture = $state<UploadedDocument | null | undefined>(undefined);
	$effect(() => {
		const id = receiptDocumentId;
		receiptPicture = undefined;
		if (!id) return;
		let current = true;
		void getDocument(id).then((found) => {
			if (current) receiptPicture = found;
		});
		return () => {
			current = false;
		};
	});

	const payment = $derived(
		reimbursementFromQuery(
			page.url.searchParams,
			store.participants.map((p) => p.id)
		)
	);
	// Settling up with someone who left is still a payment to them; everything else leaves them out.
	const participants = $derived(
		payment ? store.participants : selectableParticipants(store.participants)
	);

	const initial = $derived.by(() => {
		if (!currency || !store.ready) return null;
		if (receipt && receiptPicture === undefined) return null;
		const draftContext = { currency, formatLocale: formatPrefs.formatLocale };
		const source = store.expenses.find((e) => e.id === page.url.searchParams.get('duplicate'));
		if (source) {
			return draftFromExpense(source, participants, draftContext, {
				duplicate: { today: todayDateOnly() }
			});
		}
		if (receipt) {
			const draft = receiptDraft({
				participants,
				activeParticipantId: context.activeParticipant?.id,
				today: todayDateOnly(),
				defaults: store.prefs?.default_splitting,
				context: draftContext,
				receipt
			});
			if (!receiptPicture) draft.carried.documents = [];
			return draft;
		}
		if (payment) {
			return reimbursementDraft({
				...payment,
				participants,
				today: todayDateOnly(),
				title: m('ExpenseForm.reimbursement'),
				context: draftContext
			});
		}
		return newDraft({
			participants,
			activeParticipantId: context.activeParticipant?.id,
			today: todayDateOnly(),
			defaults: store.prefs?.default_splitting,
			context: draftContext
		});
	});

	const known = $derived(
		receiptPicture
			? [
					{
						id: receiptPicture.id,
						group: store.groupId,
						expense: '',
						file: receiptPicture.file,
						width: receiptPicture.width,
						height: receiptPicture.height,
						created: '',
						updated: ''
					}
				]
			: []
	);

	async function submit(values: ExpenseFormValues, meta: ExpenseFormMeta) {
		await store.createExpense(values, expenseId, meta);
		if (values.saveDefaultSplittingOptions) {
			try {
				await repo.groups.savePrefs({
					group: store.groupId,
					default_splitting: splittingOptionsOf(values)
				});
			} catch {
				toast.warning(m('CreatePage.defaultNotSaved'));
			}
		}
		toast.success(m('CreatePage.saved'));
		await goto(listHref);
	}
</script>

<svelte:head><title>{m('CreatePage.title')} · bananasplit</title></svelte:head>

{#if currency && initial}
	<PageHeader title={m('CreatePage.title')} back={listHref} />
	{#if receipt && receiptPicture}
		<p class="mb-4 text-sm text-muted-foreground" data-testid="receipt-note">
			{m('Receipt.check')}
		</p>
	{/if}
	<ExpenseForm
		focusTitle
		{initial}
		{expenseId}
		groupId={store.groupId}
		{currency}
		{participants}
		categories={repo.groups.categories}
		{hiddenCategories}
		documents={known}
		history={store.expenses}
		suggestCategories={!store.prefs?.category_suggestions_off}
		showFrequentCategories={!store.prefs?.frequent_categories_off}
		submitLabel={m('CreatePage.save')}
		cancelHref={listHref}
		onsubmit={submit}
	/>
{:else}
	<Shimmer rows={4} class="h-14" />
{/if}
