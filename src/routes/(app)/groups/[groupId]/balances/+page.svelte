<script lang="ts">
	import { copyText } from '#lib/clipboard.js';
	import { m, mTry } from '#lib/i18n/index.svelte.js';
	import { ArrowRight, CircleCheck, Copy, Plus, Scale, Share2 } from '@lucide/svelte';
	import { toast } from 'svelte-sonner';
	import {
		getPairwiseReimbursements,
		getSuggestedReimbursements,
		type Reimbursement
	} from '#lib/balances.js';
	import BalanceList from '#lib/components/balances/balance-list.svelte';
	import ConfirmDialog from '#lib/components/app/confirm-dialog.svelte';
	import EmptyState from '#lib/components/app/empty-state.svelte';
	import InfoHint from '#lib/components/app/info-hint.svelte';
	import UnsyncedNote from '#lib/components/app/unsynced-note.svelte';
	import Money from '#lib/components/app/money.svelte';
	import ForeignCurrency from '#lib/components/expenses/foreign-currency.svelte';
	import Shimmer from '#lib/components/app/shimmer.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { getCurrencyFromGroup } from '#lib/currency.js';
	import { todayDateOnly } from '#lib/format.js';
	import { formatPrefs } from '#lib/format-prefs.svelte.js';
	import { balanceRows, balancesText, reimbursementQuery } from '#lib/groups/balances-view.js';
	import { fieldErrors } from '#lib/form-errors.js';
	import {
		draftInput,
		reimbursementDraft,
		withForeignCauses,
		type ExpenseDraft
	} from '#lib/groups/expense-draft.js';
	import { getGroupContext } from '#lib/groups/group-context.svelte.js';
	import { tabPath } from '#lib/groups/shell.js';
	import { formatMoney } from '#lib/money.js';
	import { expenseRowToLedger } from '#lib/pb-mappers.js';
	import type { RateSource } from '#lib/rates/rate-cache.js';
	import { expenseFormSchema } from '#lib/schemas.js';

	const context = getGroupContext();
	const store = $derived(context.store);
	const group = $derived(context.group);
	const currency = $derived(group ? getCurrencyFromGroup(group) : null);
	const active = $derived(context.activeParticipant);
	const names = $derived(new Map(store.participants.map((p) => [p.id, p.name])));
	const rows = $derived(balanceRows(store.balances, store.participants));
	const pairwise = $derived(group?.pairwise_debts ?? false);
	const suggestions = $derived(
		pairwise
			? getPairwiseReimbursements(store.expenses.map(expenseRowToLedger))
			: getSuggestedReimbursements(store.balances)
	);
	const expensesHref = $derived(`/groups/${store.groupId}/expenses`);

	const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

	let confirmOpen = $state(false);
	let pending = $state<Reimbursement | null>(null);
	let draft = $state<ExpenseDraft | null>(null);
	let rateSource = $state<RateSource | null>(null);
	let errors = $state<Record<string, string>>({});

	const formContext = $derived(
		currency ? { currency, formatLocale: formatPrefs.formatLocale } : null
	);

	const shareableText = $derived(
		group && currency
			? balancesText({
					groupName: group.name,
					rows,
					suggestions,
					currency,
					moneyOptions: formatPrefs.moneyOptions,
					url: `${location.origin}${tabPath(store.groupId, 'balances')}`
				})
			: ''
	);

	async function copyBalances() {
		if (await copyText(shareableText)) toast.success(m('BalancesPage.copied'));
		else toast.error(m('BalancesPage.copyFailed'));
	}

	async function shareBalances() {
		try {
			await navigator.share({ title: group?.name, text: shareableText });
		} catch (err) {
			// Closing the share sheet is not a failure.
			if (!(err instanceof DOMException && err.name === 'AbortError'))
				toast.error(m('BalancesPage.copyFailed'));
		}
	}

	function settleUp(suggestion: Reimbursement) {
		if (!formContext) return;
		pending = suggestion;
		rateSource = null;
		errors = {};
		draft = reimbursementDraft({
			...suggestion,
			participants: store.participants,
			today: todayDateOnly(),
			title: m('ExpenseForm.reimbursement'),
			context: formContext
		});
		confirmOpen = true;
	}

	function message(path: string): string | undefined {
		const key = errors[path];
		if (!key) return undefined;
		return mTry(`ExpenseForm.errors.${key}`) ?? m('ExpenseForm.errors.invalid');
	}

	async function record() {
		if (!draft || !formContext) return;
		const values = expenseFormSchema(formContext).safeParse(draftInput(draft));
		if (!values.success) {
			errors = withForeignCauses(draft, fieldErrors(values.error));
			throw new Error(m('BalancesPage.invalid'));
		}
		await store.createExpense(values.data, undefined, {
			rateSource: values.data.originalCurrency ? rateSource : null
		});
		toast.success(m('BalancesPage.recorded'));
	}
</script>

<svelte:head><title>{m('PageTitle.balances')}</title></svelte:head>

{#if !store.ready || !currency}
	<Shimmer rows={4} class="h-14" />
{:else if store.expenses.length === 0}
	<EmptyState
		title={m('BalancesPage.noExpensesTitle')}
		description={m('BalancesPage.noExpensesHint')}
		icon={Scale}
	>
		<Button href={`${expensesHref}/create`}><Plus /> {m('BalancesPage.addExpense')}</Button>
	</EmptyState>
{:else}
	<div class="flex flex-col gap-6">
		<UnsyncedNote count={store.unsyncedCount} />
		<section aria-labelledby="balances-heading">
			<h2
				id="balances-heading"
				class="mb-1.5 px-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase"
			>
				{m('Balances.title')}
			</h2>
			<BalanceList {rows} {currency} activeParticipantId={active?.id} />
		</section>

		<section aria-labelledby="suggestions-heading">
			<div class="mb-1.5 flex items-center gap-1 px-1">
				<h2
					id="suggestions-heading"
					class="text-xs font-semibold tracking-wide text-muted-foreground uppercase"
				>
					{m('Balances.Reimbursements.title')}
				</h2>
				<InfoHint label={m('BalancesPage.explain.label')}>
					<div class="flex flex-col gap-2" data-testid="suggestions-explained">
						{#if pairwise}
							<p>{m('BalancesPage.explain.pairwise.shared')}</p>
							<p>{m('BalancesPage.explain.pairwise.more')}</p>
						{:else}
							<p>{m('BalancesPage.explain.simplified.netted')}</p>
							<p>
								{m('BalancesPage.explain.simplified.example', {
									amount: formatMoney(1000, currency, formatPrefs.moneyOptions)
								})}
							</p>
							<p>{m('BalancesPage.explain.simplified.fewest')}</p>
						{/if}
					</div>
				</InfoHint>
			</div>
			{#if suggestions.length === 0}
				<p
					class="flex items-center gap-2 rounded-xl border bg-card px-4 py-3 text-sm"
					data-testid="settled"
				>
					<CircleCheck class="size-5 shrink-0 text-success" />
					<span>
						<span class="font-medium">{m('BalancesPage.settledTitle')}.</span>
						{m('BalancesPage.settledHint')}
					</span>
				</p>
			{:else}
				<p class="mb-2 px-1 text-sm text-muted-foreground" data-testid="suggestions-hint">
					{pairwise ? m('BalancesPage.pairwiseHint') : m('BalancesPage.suggestionsHint')}
				</p>
				<ul class="divide-y rounded-xl border bg-card" data-testid="suggestions">
					{#each suggestions as suggestion (`${suggestion.from}:${suggestion.to}`)}
						<li class="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
							<div class="min-w-0 flex-1">
								<p class="flex flex-wrap items-center gap-x-1.5 font-medium">
									<span>{names.get(suggestion.from)}</span>
									<span class="sr-only">{m('BalancesPage.pays')}</span>
									<ArrowRight
										class="size-4 text-muted-foreground rtl:-scale-x-100"
										aria-hidden="true"
									/>
									<span>{names.get(suggestion.to)}</span>
								</p>
								<Money
									amount={suggestion.amount}
									{currency}
									class="text-sm text-muted-foreground"
								/>
							</div>
							{#if !context.readOnly}
								<Button variant="secondary" size="sm" onclick={() => settleUp(suggestion)}>
									{m('BalancesPage.settleUp')}
								</Button>
								<Button
									variant="outline"
									size="sm"
									href={`${expensesHref}/create?${reimbursementQuery(suggestion)}`}
								>
									{m('BalancesPage.review')}
								</Button>
							{/if}
						</li>
					{/each}
				</ul>
			{/if}
		</section>
		<div class="flex flex-wrap justify-end gap-2">
			<Button variant="outline" size="sm" onclick={copyBalances} data-testid="copy-balances">
				<Copy />
				{m('BalancesPage.copy')}
			</Button>
			{#if canShare}
				<Button variant="outline" size="sm" onclick={shareBalances}>
					<Share2 />
					{m('BalancesPage.share')}
				</Button>
			{/if}
		</div>
	</div>

	<ConfirmDialog
		bind:open={confirmOpen}
		variant="default"
		title={m('BalancesPage.confirmTitle')}
		description={pending
			? m('BalancesPage.confirm', {
					from: names.get(pending.from) ?? '',
					to: names.get(pending.to) ?? '',
					amount: formatMoney(pending.amount, currency, formatPrefs.moneyOptions)
				})
			: ''}
		confirmLabel={m('BalancesPage.settleUp')}
		onConfirm={record}
	>
		{#if draft}
			<ForeignCurrency bind:draft bind:rateSource {currency} {message} />
		{/if}
	</ConfirmDialog>
{/if}
