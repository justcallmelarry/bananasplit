<script lang="ts">
	import type { Currency } from '#lib/currency.js';
	import { formatPrefs } from '#lib/format-prefs.svelte.js';
	import { formatMoney } from '#lib/money.js';
	import { cn } from '#lib/utils.js';

	let {
		amount,
		currency,
		bold = false,
		colored = false,
		class: className
	}: {
		/** Integer minor units. */
		amount: number;
		currency: Currency;
		bold?: boolean;
		/** Positive/negative colour for balances, with an explicit sign so colour is never the only signal. */
		colored?: boolean;
		class?: string;
	} = $props();

	const text = $derived(
		formatMoney(amount, currency, { ...formatPrefs.moneyOptions, signed: colored })
	);
</script>

<span
	class={cn(
		'whitespace-nowrap tabular-nums',
		bold && 'font-bold',
		colored && amount > 0 && 'text-positive',
		colored && amount < 0 && 'text-negative',
		className
	)}
>
	{text}
</span>
