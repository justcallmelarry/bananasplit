<script lang="ts">
	import * as InputGroup from '#lib/components/ui/input-group/index.js';
	import type { Currency } from '#lib/currency.js';
	import { formatPrefs } from '#lib/format-prefs.svelte.js';
	import { getCurrencyAdornment } from '#lib/money.js';

	/**
	 * A text field for an amount with the currency where the user's locale writes it (before or
	 * after the number). The value stays the typed text; parse it with `parseMoneyInput`.
	 */
	let {
		id,
		value = $bindable(''),
		currency,
		invalid = false,
		describedBy,
		disabled = false,
		label,
		placeholder
	}: {
		id: string;
		value?: string;
		currency: Currency;
		invalid?: boolean;
		describedBy?: string;
		disabled?: boolean;
		/** For a field whose visible label is elsewhere, such as a row in a list. */
		label?: string;
		placeholder?: string;
	} = $props();

	const adornment = $derived(getCurrencyAdornment(currency, formatPrefs.moneyOptions));
</script>

<InputGroup.Root>
	{#if adornment.position === 'prefix'}
		<InputGroup.Addon><span aria-hidden="true">{adornment.text}</span></InputGroup.Addon>
	{/if}
	<InputGroup.Input
		{id}
		bind:value
		inputmode="decimal"
		autocomplete="off"
		{disabled}
		{placeholder}
		aria-label={label}
		aria-invalid={invalid}
		aria-describedby={describedBy}
	/>
	{#if adornment.position === 'suffix'}
		<InputGroup.Addon align="inline-end">
			<span aria-hidden="true">{adornment.text}</span>
		</InputGroup.Addon>
	{/if}
</InputGroup.Root>
