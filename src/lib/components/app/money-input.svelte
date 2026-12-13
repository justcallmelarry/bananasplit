<script lang="ts">
	import { m } from '#lib/i18n/index.svelte.js';
	import { Calculator } from '@lucide/svelte';
	import { tick } from 'svelte';
	import { Button } from '#lib/components/ui/button/index.js';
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
	 * (`12.50+3*2`) shows its result while typed and becomes that amount when focus leaves the field.
	 * On touch screens a calculator button opens operator keys, which a decimal keypad lacks.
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

	const KEYS = [
		{ text: '+', label: () => m('MoneyInput.keys.plus') },
		{ text: '−', label: () => m('MoneyInput.keys.minus') },
		{ text: '×', label: () => m('MoneyInput.keys.times') },
		{ text: '÷', label: () => m('MoneyInput.keys.dividedBy') },
		{ text: '(', label: () => m('MoneyInput.keys.open') },
		{ text: ')', label: () => m('MoneyInput.keys.close') }
	] as const;

	let input = $state<HTMLInputElement | null>(null);
	let keysOpen = $state(false);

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

	function leave(event: FocusEvent) {
		const to = event.relatedTarget;
		if (to instanceof Node && (event.currentTarget as HTMLElement).contains(to)) return;
		keysOpen = false;
		settle();
	}

	/** Pressing a key must not take focus from the field, or the phone's keypad closes. */
	function keepFocus(event: MouseEvent) {
		if (document.activeElement === input) event.preventDefault();
	}

	async function insert(text: string) {
		const el = input;
		if (!el) return;
		const focused = document.activeElement === el;
		const start = focused ? (el.selectionStart ?? value.length) : value.length;
		const end = focused ? (el.selectionEnd ?? start) : start;
		value = value.slice(0, start) + text + value.slice(end);
		await tick();
		el.focus();
		el.setSelectionRange(start + text.length, start + text.length);
	}

	function toggleKeys() {
		keysOpen = !keysOpen;
		input?.focus();
	}
</script>

<div class="@container flex w-full min-w-0 flex-col gap-2" onfocusout={leave}>
	<InputGroup.Root>
		{#if adornment.position === 'prefix'}
			<InputGroup.Addon><span aria-hidden="true">{adornment.text}</span></InputGroup.Addon>
		{/if}
		<InputGroup.Input
			{id}
			bind:ref={input}
			bind:value
			inputmode="decimal"
			autocomplete="off"
			{disabled}
			{placeholder}
			aria-label={label}
			aria-invalid={invalid}
			aria-describedby={describedBy}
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
		{#if !disabled}
			<InputGroup.Addon align="inline-end" class="hidden pointer-coarse:flex">
				<InputGroup.Button
					size="icon-sm"
					aria-label={m('MoneyInput.calculator')}
					aria-expanded={keysOpen}
					aria-controls="{id}-keys"
					onmousedown={keepFocus}
					onclick={toggleKeys}
				>
					<Calculator />
				</InputGroup.Button>
			</InputGroup.Addon>
		{/if}
	</InputGroup.Root>
	{#if keysOpen && !disabled}
		<div
			id="{id}-keys"
			class="grid grid-cols-3 gap-2 @3xs:grid-cols-6"
			role="group"
			aria-label={m('MoneyInput.calculator')}
		>
			{#each KEYS as key (key.text)}
				<Button
					variant="outline"
					class="text-base"
					aria-label={key.label()}
					onmousedown={keepFocus}
					onclick={() => insert(key.text)}
				>
					{key.text}
				</Button>
			{/each}
		</div>
	{/if}
</div>
