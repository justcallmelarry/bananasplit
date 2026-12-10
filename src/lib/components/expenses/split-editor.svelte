<script lang="ts">
	import Money from '#lib/components/app/money.svelte';
	import MoneyInput from '#lib/components/app/money-input.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import * as InputGroup from '#lib/components/ui/input-group/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import * as RadioGroup from '#lib/components/ui/radio-group/index.js';
	import type { Currency } from '#lib/currency.js';
	import { formatPrefs } from '#lib/format-prefs.svelte.js';
	import {
		changeSplitMode,
		previewOwed,
		setAllIncluded,
		setIncluded,
		splitEvenly,
		splitTotals,
		type ExpenseDraft
	} from '#lib/groups/expense-draft.js';
	import { formatDecimalInput } from '#lib/money.js';
	import { SPLIT_MODES, type SplitMode } from '#lib/types.js';

	/**
	 * Who the expense is for and how it is divided, with the owed amounts as they will be stored:
	 * the preview is computed by the split engine with the expense's own id.
	 */
	let {
		draft = $bindable(),
		expenseId,
		currency,
		participants,
		errorAt
	}: {
		draft: ExpenseDraft;
		expenseId: string;
		currency: Currency;
		participants: readonly { id: string; name: string }[];
		errorAt: (index: number) => string | undefined;
	} = $props();

	const t = {
		modes: {
			EVENLY: 'Evenly',
			BY_SHARES: 'By shares',
			BY_PERCENTAGE: 'By percentage',
			BY_AMOUNT: 'By amount'
		} as Record<SplitMode, string>,
		splitMode: 'Split',
		everyone: 'Select all',
		nobody: 'Select none',
		splitEvenly: 'Split evenly',
		owes: 'Owes',
		shares: (name: string) => `Shares for ${name}`,
		percentage: (name: string) => `Percentage for ${name}`,
		amount: (name: string) => `Amount for ${name}`,
		percentTotal: 'Total',
		remaining: 'Left to assign',
		over: 'Over by'
	};

	const context = $derived({ currency, formatLocale: formatPrefs.formatLocale });
	const names = $derived(new Map(participants.map((p) => [p.id, p.name])));
	const owed = $derived(previewOwed(draft, expenseId, context));
	const totals = $derived(splitTotals(draft, context));
	const allIncluded = $derived(draft.rows.every((row) => row.included));
	const includedIndex = $derived(
		new Map(draft.rows.filter((r) => r.included).map((row, i) => [row.participant, i]))
	);

	const percentText = (basisPoints: number) =>
		formatDecimalInput(basisPoints, 2, { formatLocale: formatPrefs.formatLocale, trim: true });
</script>

<div class="flex flex-col gap-4">
	<RadioGroup.Root
		value={draft.splitMode}
		onValueChange={(mode) =>
			(draft = changeSplitMode(draft, mode as SplitMode, expenseId, context))}
		aria-label={t.splitMode}
		class="grid grid-cols-2 gap-2 sm:grid-cols-4"
	>
		{#each SPLIT_MODES as mode (mode)}
			<Label
				for={`split-mode-${mode}`}
				class="flex items-center gap-2 rounded-md border p-2.5 has-data-checked:border-primary has-data-checked:bg-accent"
			>
				<RadioGroup.Item value={mode} id={`split-mode-${mode}`} />
				{t.modes[mode]}
			</Label>
		{/each}
	</RadioGroup.Root>

	<div class="flex flex-wrap gap-2">
		<Button
			type="button"
			variant="outline"
			size="sm"
			onclick={() => (draft = setAllIncluded(draft, !allIncluded, expenseId, context))}
		>
			{allIncluded ? t.nobody : t.everyone}
		</Button>
		{#if draft.splitMode === 'BY_PERCENTAGE'}
			<Button
				type="button"
				variant="outline"
				size="sm"
				onclick={() => (draft = splitEvenly(draft, expenseId, context))}
			>
				{t.splitEvenly}
			</Button>
		{/if}
	</div>

	<ul class="flex flex-col gap-2">
		{#each draft.rows as row, i (row.participant)}
			{@const name = names.get(row.participant) ?? ''}
			{@const error = errorAt(includedIndex.get(row.participant) ?? -1)}
			<li class="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md border p-2.5">
				<Checkbox
					id={`paid-for-${row.participant}`}
					checked={row.included}
					onCheckedChange={(checked) =>
						(draft = setIncluded(draft, row.participant, checked === true, expenseId, context))}
				/>
				<Label for={`paid-for-${row.participant}`} class="min-w-0 flex-1 truncate">{name}</Label>

				{#if row.included && draft.splitMode !== 'EVENLY'}
					<div class="w-32">
						{#if draft.splitMode === 'BY_AMOUNT'}
							<MoneyInput
								id={`shares-${row.participant}`}
								bind:value={draft.rows[i].shares}
								{currency}
								label={t.amount(name)}
								invalid={!!error}
							/>
						{:else}
							<InputGroup.Root>
								<InputGroup.Input
									id={`shares-${row.participant}`}
									bind:value={draft.rows[i].shares}
									inputmode="decimal"
									autocomplete="off"
									aria-label={draft.splitMode === 'BY_SHARES' ? t.shares(name) : t.percentage(name)}
									aria-invalid={!!error}
								/>
								{#if draft.splitMode === 'BY_PERCENTAGE'}
									<InputGroup.Addon align="inline-end">
										<span aria-hidden="true">%</span>
									</InputGroup.Addon>
								{/if}
							</InputGroup.Root>
						{/if}
					</div>
				{/if}

				{#if row.included && owed}
					<span class="w-24 text-right text-sm text-muted-foreground" data-testid="owed">
						<span class="sr-only">{t.owes}</span>
						<Money amount={owed.get(row.participant) ?? 0} {currency} />
					</span>
				{/if}
			</li>
		{/each}
	</ul>

	{#if totals && totals.target !== null}
		{@const difference = totals.target - totals.sum}
		<p
			class="text-sm {difference === 0 ? 'text-muted-foreground' : 'text-destructive'}"
			aria-live="polite"
		>
			{#if draft.splitMode === 'BY_PERCENTAGE'}
				{t.percentTotal}: {percentText(totals.sum)} %
			{:else if difference >= 0}
				{t.remaining}: <Money amount={difference} {currency} />
			{:else}
				{t.over}: <Money amount={-difference} {currency} />
			{/if}
		</p>
	{/if}
</div>
