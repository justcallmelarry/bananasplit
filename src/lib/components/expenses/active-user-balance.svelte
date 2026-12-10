<script lang="ts">
	import Money from '#lib/components/app/money.svelte';
	import type { Currency } from '#lib/currency.js';

	/** The signed-in participant's total balance in the group (what they are owed, or owe). */
	let { total, currency }: { total: number; currency: Currency } = $props();

	const t = { owed: 'You are owed', owe: 'You owe', settled: "You're all settled up" };
</script>

<div class="flex items-baseline justify-between gap-3 rounded-xl border bg-card px-4 py-3">
	{#if total === 0}
		<p class="font-medium">{t.settled}</p>
	{:else}
		<p class="text-sm text-muted-foreground">{total > 0 ? t.owed : t.owe}</p>
		<Money amount={total} {currency} bold colored class="text-xl" />
	{/if}
</div>
