<script lang="ts">
	import { m } from '#lib/i18n/index.svelte.js';
	import ExpenseCard from '#lib/components/expenses/expense-card.svelte';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import type { Currency } from '#lib/currency.js';
	import type { CategoryRow, ExpenseRow } from '#lib/db/types.js';
	import { formatPrefs } from '#lib/format-prefs.svelte.js';
	import { formatMoney } from '#lib/money.js';

	let {
		open = $bindable(),
		title,
		expenses,
		categories,
		participants,
		currency,
		groupId,
		activeParticipantId
	}: {
		open: boolean;
		title: string;
		expenses: readonly ExpenseRow[];
		categories: readonly CategoryRow[];
		participants: readonly { id: string; name: string }[];
		currency: Currency;
		groupId: string;
		activeParticipantId?: string;
	} = $props();

	const categoryKeys = $derived(new Map(categories.map((category) => [category.id, category.key])));
	const total = $derived(expenses.reduce((sum, expense) => sum + expense.amount, 0));
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="max-h-[85dvh] overflow-y-auto sm:max-w-lg">
		<Dialog.Header>
			<Dialog.Title>{title}</Dialog.Title>
			<Dialog.Description>
				{m('StatsExpensesDialog.summary', {
					count: expenses.length,
					total: formatMoney(total, currency, formatPrefs.moneyOptions)
				})}
			</Dialog.Description>
		</Dialog.Header>
		{#if expenses.length === 0}
			<p class="text-sm text-muted-foreground">{m('StatsExpensesDialog.empty')}</p>
		{:else}
			<ul class="divide-y overflow-hidden rounded-xl border bg-card" data-testid="stats-expenses">
				{#each expenses as expense (expense.id)}
					<ExpenseCard
						{expense}
						{currency}
						{groupId}
						{participants}
						categoryKey={categoryKeys.get(expense.category)}
						{activeParticipantId}
					/>
				{/each}
			</ul>
		{/if}
	</Dialog.Content>
</Dialog.Root>
