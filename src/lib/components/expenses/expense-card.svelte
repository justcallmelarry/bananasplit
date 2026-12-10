<script lang="ts">
	import { Paperclip } from '@lucide/svelte';
	import CategoryIcon from '#lib/components/app/category-icon.svelte';
	import ListRow from '#lib/components/app/list-row.svelte';
	import Money from '#lib/components/app/money.svelte';
	import StatusChip from '#lib/components/app/status-chip.svelte';
	import { getCurrency, type Currency } from '#lib/currency.js';
	import type { ExpenseRow } from '#lib/db/types.js';
	import type { PendingMark } from '#lib/outbox/optimistic.js';
	import { formatDateOnly } from '#lib/format.js';
	import { formatPrefs } from '#lib/format-prefs.svelte.js';
	import { categoryIcon } from '#lib/groups/category-icons.js';
	import { expenseBalanceFor, summarizePaidFor } from '#lib/groups/expense-list.js';
	import { cn } from '#lib/utils.js';

	let {
		expense,
		currency,
		groupId,
		participants,
		categoryKey,
		documentCount = 0,
		activeParticipantId,
		mark
	}: {
		expense: ExpenseRow;
		currency: Currency;
		groupId: string;
		participants: readonly { id: string; name: string }[];
		categoryKey?: string;
		documentCount?: number;
		activeParticipantId?: string;
		/** The expense's waiting change, if it has one. */
		mark?: PendingMark;
	} = $props();

	const t = {
		paidBy: (payer: string, paidFor: string) => `Paid by ${payer} for ${paidFor}`,
		receivedBy: (payer: string, paidFor: string) => `Received by ${payer} for ${paidFor}`,
		everyone: 'everyone',
		recurring: 'Recurring',
		yourBalance: 'Your balance',
		notInvolved: 'Not involved',
		documents: (count: number) => `${count} ${count === 1 ? 'document' : 'documents'}`
	};

	const summary = $derived(summarizePaidFor(expense, participants));
	const subtitle = $derived(
		t[summary.kind](
			summary.payer,
			summary.paidFor === 'everyone' ? t.everyone : summary.paidFor.join(', ')
		)
	);
	const balance = $derived(
		activeParticipantId ? expenseBalanceFor(expense, activeParticipantId) : null
	);
	const originalCurrency = $derived(
		expense.original_currency && expense.original_currency !== currency.code
			? getCurrency(expense.original_currency)
			: null
	);
	const locale = $derived(formatPrefs.formatLocale ?? 'en');
	const date = $derived(formatDateOnly(expense.expense_date, locale, { dateStyle: 'medium' }));
</script>

<ListRow
	title={expense.title}
	{subtitle}
	href={`/groups/${groupId}/expenses/${expense.id}/edit`}
	titleClass={expense.is_reimbursement ? 'italic' : undefined}
>
	{#snippet leading()}
		<CategoryIcon icon={categoryIcon(categoryKey)} />
	{/snippet}
	{#snippet chips()}
		{#if mark}
			<span data-testid="pending-mark" data-status={mark.status}>
				<StatusChip
					status={mark.status === 'failed'
						? 'failed'
						: mark.status === 'conflict'
							? 'conflict'
							: 'pending'}
				/>
			</span>
		{/if}
		{#if expense.series}
			<StatusChip status="automatic" label={t.recurring} />
		{/if}
	{/snippet}
	{#snippet detail()}
		{#if activeParticipantId}
			<p class="truncate text-xs text-muted-foreground">
				{#if balance}
					{t.yourBalance}
					<Money amount={balance.total} {currency} bold colored />
					{#if balance.paid > 0 && balance.paidFor > 0}
						(<Money amount={balance.paid} {currency} /> - <Money
							amount={balance.paidFor}
							{currency}
						/>)
					{/if}
				{:else}
					{t.notInvolved}
				{/if}
			</p>
		{/if}
	{/snippet}
	{#snippet trailing()}
		<div class="flex shrink-0 flex-col items-end gap-0.5 text-xs text-muted-foreground">
			<Money
				amount={expense.amount}
				{currency}
				bold={!expense.is_reimbursement}
				class={cn('text-sm text-foreground', expense.is_reimbursement && 'italic')}
			/>
			{#if originalCurrency}
				<Money amount={expense.original_amount} currency={originalCurrency} />
			{/if}
			{#if documentCount > 0}
				<span class="inline-flex items-center gap-1" aria-label={t.documents(documentCount)}>
					<Paperclip class="size-3.5" aria-hidden="true" />
					{documentCount}
				</span>
			{/if}
			<span>{date}</span>
		</div>
	{/snippet}
</ListRow>
