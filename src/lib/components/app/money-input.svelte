<script lang="ts">
	import { m } from '#lib/i18n/index.svelte.js';
	import * as InputGroup from '#lib/components/ui/input-group/index.js';
	import type { Currency } from '#lib/currency.js';
	import { formatPrefs } from '#lib/format-prefs.svelte.js';
	import {
		formatDecimalInput,
		formatMoney,
		getCurrencyAdornment,
		isMoneyExpression,
		parseMoneyInput
	} from '#lib/money.js';

	/**
	 * A text field for an amount with the currency where the user's locale writes it (before or
	 * after the number). The value stays the typed text; parse it with `parseMoneyInput`. Arithmetic
	 * (`12.50+3*2`) shows its result while typed and becomes that amount when the field loses focus.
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

	const options = $derived(formatPrefs.moneyOptions);
	const adornment = $derived(getCurrencyAdornment(currency, options));
	const result = $derived.by(() => {
		if (!isMoneyExpression(value, currency, options)) return null;
		const parsed = parseMoneyInput(value, currency, options);
		return parsed.ok ? parsed.amount : null;
	});

	function settle() {
		if (result === null) return;
		value = formatDecimalInput(result, currency.decimal_digits, {
			formatLocale: options.formatLocale
		});
	}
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
		onblur={settle}
	/>
	{#if result !== null}
		<InputGroup.Addon align="inline-end">
			<span class="tabular-nums" aria-live="polite" data-testid="money-input-result">
				{m('MoneyInput.result', { amount: formatMoney(result, currency, options) })}
			</span>
		</InputGroup.Addon>
	{:else if adornment.position === 'suffix'}
		<InputGroup.Addon align="inline-end">
			<span aria-hidden="true">{adornment.text}</span>
		</InputGroup.Addon>
	{/if}
</InputGroup.Root>
