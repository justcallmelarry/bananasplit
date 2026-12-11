<script lang="ts">
	import { m } from '#lib/i18n/index.svelte.js';
	import Money from '#lib/components/app/money.svelte';
	import type { Currency } from '#lib/currency.js';

	/** The signed-in participant's total balance in the group (what they are owed, or owe). */
	let { total, currency }: { total: number; currency: Currency } = $props();
</script>

<div class="flex items-baseline justify-between gap-3 rounded-xl border bg-card px-4 py-3">
	{#if total === 0}
		<p class="font-medium">{m('ActiveUserBalance.settled')}</p>
	{:else}
		<p class="text-sm text-muted-foreground">
			{total > 0 ? m('Groups.GlobalBalance.owedToYou') : m('Groups.GlobalBalance.youOwe')}
		</p>
		<Money amount={total} {currency} bold colored class="text-xl" />
	{/if}
</div>
