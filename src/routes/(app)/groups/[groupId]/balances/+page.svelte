<script lang="ts">
	import { ArrowRight, CircleCheck, CircleDashed, Plus, Scale } from '@lucide/svelte';
	import { toast } from 'svelte-sonner';
	import { getSuggestedReimbursements, type Reimbursement } from '#lib/balances.js';
	import BalanceList from '#lib/components/balances/balance-list.svelte';
	import ConfirmDialog from '#lib/components/app/confirm-dialog.svelte';
	import EmptyState from '#lib/components/app/empty-state.svelte';
	import Money from '#lib/components/app/money.svelte';
	import Shimmer from '#lib/components/app/shimmer.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { getCurrencyFromGroup } from '#lib/currency.js';
	import { todayDateOnly } from '#lib/format.js';
	import { formatPrefs } from '#lib/format-prefs.svelte.js';
	import { balanceRows, reimbursementQuery } from '#lib/groups/balances-view.js';
	import { draftInput, reimbursementDraft } from '#lib/groups/expense-draft.js';
	import { getGroupContext } from '#lib/groups/group-context.svelte.js';
	import { formatMoney } from '#lib/money.js';
	import { unsyncedChanges } from '#lib/pending-changes.svelte.js';
	import { expenseFormSchema } from '#lib/schemas.js';

	const t = {
		balances: 'Balances',
		suggestions: 'Suggested reimbursements',
		suggestionsHint: 'The fewest simple payments that settle everyone up.',
		settledTitle: 'Everyone is settled up',
		settledHint: 'Nobody owes anybody anything.',
		noExpensesTitle: 'No balances yet',
		noExpensesHint: 'Balances appear once the group has an expense.',
		addExpense: 'Add expense',
		pays: 'pays',
		settleUp: 'Settle up',
		review: 'Review',
		confirmTitle: 'Record this payment?',
		confirm: (from: string, to: string, amount: string) =>
			`This adds a reimbursement to the group: ${from} paid ${to} ${amount}.`,
		recorded: 'Payment recorded',
		reimbursement: 'Reimbursement',
		invalid: 'This payment could not be recorded.'
	};

	const context = getGroupContext();
	const store = $derived(context.store);
	const group = $derived(context.group);
	const currency = $derived(group ? getCurrencyFromGroup(group) : null);
	const active = $derived(context.activeParticipant);
	const names = $derived(new Map(store.participants.map((p) => [p.id, p.name])));
	const rows = $derived(balanceRows(store.balances, store.participants));
	const suggestions = $derived(getSuggestedReimbursements(store.balances));
	const expensesHref = $derived(`/groups/${store.groupId}/expenses`);

	let confirmOpen = $state(false);
	let pending = $state<Reimbursement | null>(null);

	function settleUp(suggestion: Reimbursement) {
		pending = suggestion;
		confirmOpen = true;
	}

	async function record() {
		if (!pending || !currency) return;
		const formContext = { currency, formatLocale: formatPrefs.formatLocale };
		const draft = reimbursementDraft({
			...pending,
			participants: store.participants,
			today: todayDateOnly(),
			title: t.reimbursement,
			context: formContext
		});
		const values = expenseFormSchema(formContext).safeParse(draftInput(draft));
		if (!values.success) throw new Error(t.invalid);
		await store.createExpense(values.data);
		toast.success(t.recorded);
	}
</script>

<svelte:head><title>Balances · bananasplit</title></svelte:head>

{#if !store.ready || !currency}
	<Shimmer rows={4} class="h-14" />
{:else if store.expenses.length === 0}
	<EmptyState title={t.noExpensesTitle} description={t.noExpensesHint} icon={Scale}>
		<Button href={`${expensesHref}/create`}><Plus /> {t.addExpense}</Button>
	</EmptyState>
{:else}
	<div class="flex flex-col gap-6">
		{#if store.unsyncedCount > 0}
			<p
				class="flex items-center gap-2 rounded-xl border bg-card px-4 py-2.5 text-sm text-muted-foreground"
				data-testid="unsynced-note"
			>
				<CircleDashed class="size-4 shrink-0 text-pending" aria-hidden="true" />
				<span>
					Includes {unsyncedChanges(store.unsyncedCount)}. They are not on the server yet.
				</span>
			</p>
		{/if}
		<section aria-labelledby="balances-heading">
			<h2
				id="balances-heading"
				class="mb-1.5 px-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase"
			>
				{t.balances}
			</h2>
			<BalanceList {rows} {currency} activeParticipantId={active?.id} />
		</section>

		<section aria-labelledby="suggestions-heading">
			<h2
				id="suggestions-heading"
				class="mb-1.5 px-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase"
			>
				{t.suggestions}
			</h2>
			{#if suggestions.length === 0}
				<p
					class="flex items-center gap-2 rounded-xl border bg-card px-4 py-3 text-sm"
					data-testid="settled"
				>
					<CircleCheck class="size-5 shrink-0 text-success" />
					<span><span class="font-medium">{t.settledTitle}.</span> {t.settledHint}</span>
				</p>
			{:else}
				<p class="mb-2 px-1 text-sm text-muted-foreground">{t.suggestionsHint}</p>
				<ul class="divide-y rounded-xl border bg-card" data-testid="suggestions">
					{#each suggestions as suggestion (`${suggestion.from}:${suggestion.to}`)}
						<li class="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
							<div class="min-w-0 flex-1">
								<p class="flex flex-wrap items-center gap-x-1.5 font-medium">
									<span>{names.get(suggestion.from)}</span>
									<span class="sr-only">{t.pays}</span>
									<ArrowRight class="size-4 text-muted-foreground" aria-hidden="true" />
									<span>{names.get(suggestion.to)}</span>
								</p>
								<Money
									amount={suggestion.amount}
									{currency}
									class="text-sm text-muted-foreground"
								/>
							</div>
							<Button variant="secondary" size="sm" onclick={() => settleUp(suggestion)}>
								{t.settleUp}
							</Button>
							<Button
								variant="outline"
								size="sm"
								href={`${expensesHref}/create?${reimbursementQuery(suggestion)}`}
							>
								{t.review}
							</Button>
						</li>
					{/each}
				</ul>
			{/if}
		</section>
	</div>

	<ConfirmDialog
		bind:open={confirmOpen}
		variant="default"
		title={t.confirmTitle}
		description={pending
			? t.confirm(
					names.get(pending.from) ?? '',
					names.get(pending.to) ?? '',
					formatMoney(pending.amount, currency, formatPrefs.moneyOptions)
				)
			: ''}
		confirmLabel={t.settleUp}
		onConfirm={record}
	/>
{/if}
