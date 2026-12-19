<script lang="ts">
	import { m } from '#lib/i18n/index.svelte.js';
	import { Paperclip, Pencil } from '@lucide/svelte';
	import CategoryIcon from '#lib/components/app/category-icon.svelte';
	import ListRow from '#lib/components/app/list-row.svelte';
	import Money from '#lib/components/app/money.svelte';
	import StatusChip from '#lib/components/app/status-chip.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { getCurrency, type Currency } from '#lib/currency.js';
	import type { ExpenseRow } from '#lib/db/types.js';
	import type { PendingMark } from '#lib/outbox/optimistic.js';
	import { formatPrefs } from '#lib/format-prefs.svelte.js';
	import { categoryIcon } from '#lib/groups/category-icons.js';
	import {
		expenseBalanceFor,
		expenseNumberLabel,
		summarizePaidFor
	} from '#lib/groups/expense-list.js';
	import { expenseEditPath, expensePath } from '#lib/groups/shell.js';
	import { cn } from '#lib/utils.js';

	let {
		expense,
		currency,
		groupId,
		participants,
		categoryKey,
		documentCount = 0,
		editable = false,
		activeParticipantId,
		mark
	}: {
		expense: ExpenseRow;
		currency: Currency;
		groupId: string;
		participants: readonly { id: string; name: string }[];
		categoryKey?: string;
		documentCount?: number;
		/** Adds a button beside the row that opens the form straight away. */
		editable?: boolean;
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
	const date = $derived(formatPrefs.longDate(expense.expense_date));
	const number = $derived(expenseNumberLabel(expense.number));
	const titleId = $derived(`expense-title-${expense.id}`);
</script>

{#snippet edit()}
	<Button
		href={expenseEditPath(groupId, expense.id, 'list')}
		variant="ghost"
		size="icon"
		class="me-1.5 self-center text-muted-foreground"
		aria-label={m('ExpenseCard.edit')}
		aria-describedby={titleId}
		data-testid="expense-edit"
	>
		<Pencil aria-hidden="true" />
	</Button>
{/snippet}

<ListRow
	title={expense.title}
	{subtitle}
	{titleId}
	href={expensePath(groupId, expense.id)}
	titleClass={expense.is_reimbursement ? 'italic' : undefined}
	action={editable ? edit : undefined}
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
			<span class="flex gap-1.5">
				{#if number}
					<span class="tabular-nums" data-testid="expense-number">{number}</span>
				{/if}
				<span>{date}</span>
			</span>
			{#if originalCurrency || documentCount > 0}
				<span class="flex items-center gap-1.5">
					{#if originalCurrency}
						<Money amount={expense.original_amount} currency={originalCurrency} />
					{/if}
					{#if documentCount > 0}
						<span
							class="inline-flex items-center gap-1"
							aria-label={m('ExpenseCard.documents', { count: documentCount })}
						>
							<Paperclip class="size-3.5" aria-hidden="true" />
							{documentCount}
						</span>
					{/if}
				</span>
			{/if}
		</div>
	{/snippet}
</ListRow>
