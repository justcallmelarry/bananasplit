<script lang="ts">
	import { m } from '#lib/i18n/index.svelte.js';
	import DateInput from '#lib/components/app/date-input.svelte';
	import FormField from '#lib/components/app/form-field.svelte';
	import * as Select from '#lib/components/ui/select/index.js';
	import { formatPrefs } from '#lib/format-prefs.svelte.js';
	import type { ExpenseDraft } from '#lib/groups/expense-draft.js';
	import { anchorDayOf, nextOccurrence, remainingOccurrences } from '#lib/groups/recurrence.js';
	import { isCalendarDate } from '#lib/rules.js';
	import { RECURRENCE_RULES } from '#lib/types.js';

	/**
	 * The Repeat section of the expense form: the rule, the optional last date (bananasplit#164) and
	 * what that leaves.
	 */
	let {
		draft = $bindable(),
		message
	}: {
		draft: ExpenseDraft;
		message: (path: string) => string | undefined;
	} = $props();

	const HELP_ID = 'expense-recurrence-help';
	const withHelp = (describedBy: string | undefined) =>
		describedBy ? `${describedBy} ${HELP_ID}` : HELP_ID;

	const rule = $derived(draft.recurrenceRule === 'NONE' ? null : draft.recurrenceRule);
	const next = $derived(rule ? nextOccurrence(draft.expenseDate, rule) : null);
	const remaining = $derived(
		rule && isCalendarDate(draft.recurrenceEndDate) && !message('recurrenceEndDate')
			? remainingOccurrences(
					rule,
					draft.expenseDate,
					anchorDayOf(draft.expenseDate) ?? undefined,
					draft.recurrenceEndDate
				)
			: null
	);
</script>

<!-- One control in two fields: side by side from sm up, with one help line for both. -->
<div class="grid gap-3 sm:grid-cols-2 sm:items-start">
	<FormField
		id="expense-recurrence"
		label={m('ExpenseForm.recurrence')}
		error={message('recurrenceRule')}
	>
		{#snippet children({ id, invalid, describedBy })}
			<Select.Root type="single" bind:value={draft.recurrenceRule}>
				<Select.Trigger
					{id}
					class="w-full"
					aria-invalid={invalid}
					aria-describedby={withHelp(describedBy)}
				>
					{m(`ExpenseForm.rules.${draft.recurrenceRule}`)}
				</Select.Trigger>
				<Select.Content>
					{#each RECURRENCE_RULES as value (value)}
						<Select.Item {value} label={m(`ExpenseForm.rules.${value}`)} />
					{/each}
				</Select.Content>
			</Select.Root>
		{/snippet}
	</FormField>

	{#if rule}
		<FormField
			id="expense-recurrence-end"
			label={m('ExpenseForm.endDate')}
			error={message('recurrenceEndDate')}
		>
			{#snippet children({ id, invalid, describedBy })}
				<DateInput
					{id}
					bind:value={draft.recurrenceEndDate}
					min={next ?? undefined}
					emptyText={m('ExpenseForm.endDateNone')}
					{invalid}
					describedBy={withHelp(describedBy)}
				/>
			{/snippet}
		</FormField>
	{/if}
</div>

<div id={HELP_ID} class="flex flex-col gap-1 text-sm text-muted-foreground">
	<p>{rule ? m('ExpenseForm.endDateHelp') : m('ExpenseForm.recurrenceHelp')}</p>
	{#if next}
		<p data-testid="next-occurrence">
			{m('ExpenseForm.next', { date: formatPrefs.longDate(next) })}
		</p>
	{/if}
	{#if remaining && remaining.count > 0}
		<p data-testid="recurrence-remaining">
			{m('ExpenseForm.endRemaining', {
				count: remaining.count,
				last: remaining.last ? formatPrefs.longDate(remaining.last) : ''
			})}
		</p>
	{/if}
</div>
