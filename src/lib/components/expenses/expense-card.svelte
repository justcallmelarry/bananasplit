<script lang="ts">
	import { m } from '#lib/i18n/index.svelte.js';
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
		onViewDocuments,
		activeParticipantId,
		mark
	}: {
		expense: ExpenseRow;
		currency: Currency;
		groupId: string;
		participants: readonly { id: string; name: string }[];
		categoryKey?: string;
		documentCount?: number;
		/** Makes the paperclip a button that opens the documents instead of a plain count. */
		onViewDocuments?: () => void;
		activeParticipantId?: string;
		/** The expense's waiting change, if it has one. */
		mark?: PendingMark;
	} = $props();

	const summary = $derived(summarizePaidFor(expense, participants));
	const subtitle = $derived.by(() => {
		const paidFor =
			summary.paidFor === 'everyone' ? m('ExpenseCard.everyone') : summary.paidFor.join(', ');
		return summary.kind === 'paidBy'
			? m('ExpenseCard.paidBy', { payer: summary.payer, paidFor })
			: m('ExpenseCard.receivedBy', { payer: summary.payer, paidFor });
	});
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
			<StatusChip status="automatic" label={m('ExpenseCard.recurring')} />
		{/if}
	{/snippet}
	{#snippet detail()}
		{#if activeParticipantId}
			<p class="truncate text-xs text-muted-foreground">
				{#if balance}
					{m('ExpenseCard.yourBalance')}
					<Money amount={balance.total} {currency} bold colored />
					{#if balance.paid > 0 && balance.paidFor > 0}
						(<Money amount={balance.paid} {currency} /> - <Money
							amount={balance.paidFor}
							{currency}
						/>)
					{/if}
				{:else}
					{m('ExpenseCard.notInvolved')}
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
			{#if documentCount > 0 && !onViewDocuments}
				<span
					class="inline-flex items-center gap-1"
					aria-label={m('ExpenseCard.documents', { count: documentCount })}
				>
					<Paperclip class="size-3.5" aria-hidden="true" />
					{documentCount}
				</span>
			{/if}
			<span>{date}</span>
		</div>
	{/snippet}
	{#snippet action()}
		{#if documentCount > 0 && onViewDocuments}
			<button
				type="button"
				class="me-2 inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1 self-center rounded-md px-2 text-xs text-muted-foreground outline-none hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/50"
				aria-label={m('ExpenseCard.viewDocuments', { count: documentCount })}
				data-testid="expense-documents-open"
				onclick={onViewDocuments}
			>
				<Paperclip class="size-3.5" aria-hidden="true" />
				{documentCount}
			</button>
		{/if}
	{/snippet}
</ListRow>
