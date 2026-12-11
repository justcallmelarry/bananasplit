<script lang="ts">
	import { RefreshCw } from '@lucide/svelte';
	import { untrack } from 'svelte';
	import { fetchRate } from '#lib/api/rates.js';
	import FormField from '#lib/components/app/form-field.svelte';
	import MoneyInput from '#lib/components/app/money-input.svelte';
	import CurrencySelect from '#lib/components/groups/currency-select.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import { connectivity } from '#lib/connectivity/connectivity.svelte.js';
	import { getCurrency, type Currency } from '#lib/currency.js';
	import { formatDateOnly } from '#lib/format.js';
	import { formatPrefs } from '#lib/format-prefs.svelte.js';
	import { convertedForeign, type ExpenseDraft } from '#lib/groups/expense-draft.js';
	import { m } from '#lib/i18n/index.svelte.js';
	import { formatMoney, formatRate, formatRateInput, parseRateInput } from '#lib/money.js';

	/**
	 * The "spent in another currency" block of the expense form (bananasplit#40). An expense is
	 * typed in the other currency and the group amount follows; a reimbursement keeps its group
	 * amount and the amount to transfer follows. The rate is looked up from the server unless the
	 * user typed one, and can always be typed (offline, or when there is none for the date).
	 */
	let {
		draft = $bindable(),
		currency,
		message
	}: {
		draft: ExpenseDraft;
		/** The group currency. */
		currency: Currency;
		message: (path: string) => string | undefined;
	} = $props();

	type Lookup =
		| { status: 'idle' }
		| { status: 'loading' }
		| { status: 'found'; date: string }
		| { status: 'none' }
		| { status: 'failed' };

	let open = $state(untrack(() => draft.foreign.currency !== ''));
	let lookup = $state<Lookup>({ status: 'idle' });
	// A stored or typed rate is kept; only "look up again" and a fresh choice of currency replace it.
	let rateTyped = $state(untrack(() => draft.foreign.rate !== ''));
	let lookups = 0;

	const other = $derived(draft.foreign.currency ? getCurrency(draft.foreign.currency) : null);
	const context = $derived({ currency, formatLocale: formatPrefs.formatLocale });
	const offline = $derived(!connectivity.online);

	function toggle(on: boolean) {
		open = on;
		if (!on) {
			draft.foreign = { currency: '', amount: '', rate: '' };
			rateTyped = false;
			lookup = { status: 'idle' };
		}
	}

	function chooseCurrency() {
		rateTyped = false;
	}

	// What follows from what was typed. Skipped until an input differs from how the form opened, so
	// editing an expense never recalculates a stored amount from a rounded rate.
	const inputsKey = () =>
		JSON.stringify([
			draft.foreign.currency,
			draft.isReimbursement,
			draft.isReimbursement ? draft.amount : draft.foreign.amount,
			draft.foreign.rate
		]);
	let lastKey = untrack(inputsKey);
	$effect(() => {
		const key = inputsKey();
		const converted = convertedForeign($state.snapshot(draft), context);
		untrack(() => {
			if (key === lastKey || !draft.foreign.currency) return;
			lastKey = key;
			if (draft.isReimbursement) draft.foreign.amount = converted;
			else draft.amount = converted;
			lastKey = inputsKey();
		});
	});

	$effect(() => {
		const code = draft.foreign.currency;
		const date = draft.expenseDate;
		if (!code || !/^\d{4}-\d{2}-\d{2}$/.test(date) || rateTyped) return;
		if (offline) {
			lookup = { status: 'idle' };
			return;
		}
		const run = ++lookups;
		lookup = { status: 'loading' };
		const timer = setTimeout(async () => {
			try {
				const [entry] = await fetchRate({ date, base: code, quote: currency.code });
				if (run !== lookups) return;
				if (!entry) {
					lookup = { status: 'none' };
					return;
				}
				draft.foreign.rate = formatRateInput(entry.rate, formatPrefs.formatLocale);
				lookup = { status: 'found', date: entry.date };
			} catch (err) {
				if (run !== lookups || (err as { isAbort?: boolean }).isAbort) return;
				lookup = { status: 'failed' };
			}
		}, 300);
		return () => {
			clearTimeout(timer);
			lookups++;
		};
	});

	const rateLine = $derived.by(() => {
		if (!other || !draft.foreign.rate) return '';
		const parsed = parseRateInput(draft.foreign.rate, formatPrefs.formatLocale);
		if (!parsed.ok || !(parsed.rate > 0)) return '';
		return m('ExpenseForm.foreign.rateLine', {
			from: formatMoney(10 ** other.decimal_digits, other, formatPrefs.moneyOptions),
			to: formatRate(parsed.rate, currency, formatPrefs.moneyOptions)
		});
	});
	const fromDate = $derived(
		lookup.status === 'found' && lookup.date !== draft.expenseDate
			? formatDateOnly(lookup.date, formatPrefs.formatLocale ?? 'en', { dateStyle: 'medium' })
			: null
	);
</script>

<div class="flex flex-col gap-4" data-testid="foreign-currency">
	<div class="flex items-center gap-2">
		<Checkbox
			id="expense-foreign"
			checked={open}
			onCheckedChange={(checked) => toggle(checked === true)}
		/>
		<Label for="expense-foreign">
			{draft.isReimbursement
				? m('ExpenseForm.foreign.toggleReimbursement')
				: m('ExpenseForm.foreign.toggle')}
		</Label>
	</div>

	{#if open}
		<div class="grid gap-4 sm:grid-cols-2">
			<FormField
				id="expense-original-currency"
				label={m('ExpenseForm.foreign.currency')}
				error={message('originalCurrency')}
			>
				{#snippet children({ id, invalid, describedBy })}
					<CurrencySelect
						{id}
						bind:code={draft.foreign.currency}
						allowCustom={false}
						exclude={currency.code}
						{invalid}
						{describedBy}
						onchange={chooseCurrency}
					/>
				{/snippet}
			</FormField>

			{#if other}
				<FormField
					id="expense-original-amount"
					label={draft.isReimbursement
						? m('ExpenseForm.foreign.payAmount', { currency: other.code })
						: m('ExpenseForm.foreign.originalAmount', { currency: other.code })}
					error={message('originalAmount')}
				>
					{#snippet children({ id, invalid, describedBy })}
						<MoneyInput
							{id}
							bind:value={draft.foreign.amount}
							currency={other}
							disabled={draft.isReimbursement}
							{invalid}
							{describedBy}
						/>
					{/snippet}
				</FormField>
			{/if}
		</div>

		{#if other}
			<FormField
				id="expense-rate"
				label={m('ExpenseForm.foreign.rate')}
				description={rateLine || undefined}
				error={message('conversionRate')}
			>
				{#snippet children({ id, invalid, describedBy })}
					<div class="flex items-center gap-2">
						<Input
							{id}
							class="sm:w-48"
							inputmode="decimal"
							autocomplete="off"
							bind:value={draft.foreign.rate}
							oninput={() => (rateTyped = true)}
							aria-invalid={invalid}
							aria-describedby={describedBy}
						/>
						<Button
							type="button"
							variant="outline"
							size="icon"
							aria-label={m('ExpenseForm.foreign.refresh')}
							title={offline ? m('ExpenseForm.foreign.offline') : m('ExpenseForm.foreign.refresh')}
							disabled={offline || lookup.status === 'loading'}
							onclick={() => (rateTyped = false)}
						>
							{#if lookup.status === 'loading'}<Spinner />{:else}<RefreshCw />{/if}
						</Button>
					</div>
				{/snippet}
			</FormField>
			<p class="-mt-2 text-sm text-muted-foreground" aria-live="polite" data-testid="rate-status">
				{#if offline}
					{m('ExpenseForm.foreign.offline')}
				{:else if lookup.status === 'loading'}
					{m('ExpenseForm.foreign.loading')}
				{:else if lookup.status === 'none'}
					{m('ExpenseForm.foreign.none')}
				{:else if lookup.status === 'failed'}
					{m('ExpenseForm.foreign.failed')}
				{:else if fromDate}
					{m('ExpenseForm.foreign.fromDate', { date: fromDate })}
				{/if}
				{#if !draft.isReimbursement}
					{m('ExpenseForm.foreign.groupAmountHelp', { currency: currency.code || currency.symbol })}
				{/if}
			</p>
		{/if}
	{/if}
</div>
