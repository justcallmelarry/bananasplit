<script lang="ts">
	import { m } from '#lib/i18n/index.svelte.js';
	import { RotateCcw, Trash2 } from '@lucide/svelte';
	import { toast } from 'svelte-sonner';
	import EmptyState from '#lib/components/app/empty-state.svelte';
	import Money from '#lib/components/app/money.svelte';
	import SectionCard from '#lib/components/app/section-card.svelte';
	import StatusChip from '#lib/components/app/status-chip.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { config } from '#lib/config.svelte.js';
	import type { Currency } from '#lib/currency.js';
	import type { ExpenseRow } from '#lib/db/types.js';
	import { formatPrefs } from '#lib/format-prefs.svelte.js';
	import { canRestoreExpense, purgeDay } from '#lib/groups/deleted-expenses.js';
	import { expensePath } from '#lib/groups/shell.js';
	import type { PendingMark } from '#lib/outbox/optimistic.js';

	/** Soft-deleted expenses (bananasplit#177), listed under the Deleted tab of the expenses page, each with Restore. */
	let {
		groupId,
		expenses,
		currency,
		marks,
		readOnly = false,
		onRestore
	}: {
		groupId: string;
		expenses: readonly ExpenseRow[];
		currency: Currency;
		marks: Map<string, PendingMark>;
		readOnly?: boolean;
		onRestore: (expenseId: string) => Promise<void>;
	} = $props();

	const graceDays = $derived(config.current.expenseDeletionGraceDays);

	async function restore(expense: ExpenseRow) {
		await onRestore(expense.id);
		toast.success(m('DeletedExpenses.restored', { title: expense.title }));
	}
</script>

<div class="flex flex-col gap-3" data-testid="deleted-expenses">
	<p class="px-1 text-sm text-muted-foreground">{m('DeletedExpenses.description')}</p>
	{#if expenses.length === 0}
		<EmptyState title={m('DeletedExpenses.empty')} icon={Trash2} />
	{:else}
		<SectionCard flush>
			<ul class="divide-y">
				{#each expenses as expense (expense.id)}
					{@const day = purgeDay(expense, graceDays)}
					{@const restorable = canRestoreExpense(expense, graceDays)}
					{@const mark = marks.get(expense.id)}
					<li class="flex min-h-14 items-center gap-3 px-4 py-2.5" data-testid="deleted-expense">
						<a href={expensePath(groupId, expense.id)} class="min-w-0 flex-1">
							<span class="flex items-center gap-2">
								<span
									class="block truncate font-medium text-muted-foreground line-through"
									class:italic={expense.is_reimbursement}
								>
									{expense.title}
								</span>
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
							</span>
							<span class="block text-sm text-muted-foreground">
								{restorable && day
									? m('DeletedExpenses.row', { date: formatPrefs.longDate(day) })
									: m('DeletedExpenses.expired')}
							</span>
						</a>
						<Money amount={expense.amount} {currency} class="text-sm text-muted-foreground" />
						{#if !readOnly && restorable}
							<Button
								variant="outline"
								size="sm"
								aria-label={m('DeletedExpenses.restoreLabel', { title: expense.title })}
								data-testid="deleted-expense-restore"
								onclick={() => restore(expense)}
							>
								<RotateCcw aria-hidden="true" />
								{m('DeletedExpenses.restore')}
							</Button>
						{/if}
					</li>
				{/each}
			</ul>
		</SectionCard>
	{/if}
</div>
