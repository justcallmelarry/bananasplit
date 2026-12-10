<script lang="ts">
	import ExpenseList from '#lib/components/expenses/expense-list.svelte';
	import ActiveUserBalance from '#lib/components/expenses/active-user-balance.svelte';
	import { getCurrencyFromGroup } from '#lib/currency.js';
	import { getGroupContext } from '#lib/groups/group-context.svelte.js';
	import { repo } from '#lib/repo/index.js';

	const context = getGroupContext();
	const store = $derived(context.store);
	const group = $derived(context.group);
	const currency = $derived(group ? getCurrencyFromGroup(group) : null);
	const active = $derived(context.activeParticipant);
	const balance = $derived(active ? (store.balances[active.id]?.total ?? 0) : null);
</script>

<svelte:head><title>Expenses · bananasplit</title></svelte:head>

{#if group && currency}
	<div class="flex flex-col gap-4">
		{#if balance !== null && store.expenses.length > 0}
			<ActiveUserBalance total={balance} {currency} />
		{/if}
		<ExpenseList
			groupId={store.groupId}
			expenses={store.expenses}
			participants={store.participants}
			documents={store.documents}
			categories={repo.groups.categories}
			{currency}
			activeParticipantId={active?.id}
			marks={store.marks}
			ready={store.ready}
		/>
	</div>
{/if}
