<script lang="ts" module>
	import type { FieldErrors } from '#lib/form-errors.js';
	import type { ExpenseFormValues } from '#lib/schemas.js';

	/** Resolves with field errors (keyed by path) to show them, or nothing when done. */
	export type ExpenseFormSubmit = (values: ExpenseFormValues) => Promise<FieldErrors | void>;
</script>

<script lang="ts">
	import { ChevronDown, Copy } from '@lucide/svelte';
	import { untrack } from 'svelte';
	import { toast } from 'svelte-sonner';
	import ConfirmDialog from '#lib/components/app/confirm-dialog.svelte';
	import FormField from '#lib/components/app/form-field.svelte';
	import InlineError from '#lib/components/app/inline-error.svelte';
	import MoneyInput from '#lib/components/app/money-input.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import * as Collapsible from '#lib/components/ui/collapsible/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import { Textarea } from '#lib/components/ui/textarea/index.js';
	import type { Currency } from '#lib/currency.js';
	import type { CategoryRow } from '#lib/db/types.js';
	import { fieldErrors } from '#lib/form-errors.js';
	import { formatDateOnly } from '#lib/format.js';
	import { formatPrefs } from '#lib/format-prefs.svelte.js';
	import { draftInput, type ExpenseDraft } from '#lib/groups/expense-draft.js';
	import { nextOccurrence } from '#lib/groups/recurrence.js';
	import { expenseFormSchema } from '#lib/schemas.js';
	import { RECURRENCE_RULES, type RecurrenceRule } from '#lib/types.js';
	import SplitEditor from './split-editor.svelte';

	/** Create and edit form for an expense (bananasplit#31). */
	let {
		initial,
		expenseId,
		currency,
		participants,
		categories,
		submitLabel,
		cancelHref,
		externalReference,
		onsubmit,
		ondelete
	}: {
		initial: ExpenseDraft;
		/** The id the expense is saved under: the split preview is seeded with it. */
		expenseId: string;
		currency: Currency;
		participants: readonly { id: string; name: string }[];
		categories: readonly CategoryRow[];
		submitLabel: string;
		cancelHref: string;
		externalReference?: { source: string; id: string } | null;
		onsubmit: ExpenseFormSubmit;
		ondelete?: () => Promise<unknown>;
	} = $props();

	const t = {
		title: 'Title',
		titlePlaceholder: 'e.g. Dinner at the harbour',
		date: 'Date',
		amount: 'Amount',
		reimbursement: 'This is a reimbursement',
		reimbursementHelp: 'A payment between participants. It stays out of spending totals.',
		category: 'Category',
		noCategory: 'No category',
		paidBy: 'Paid by',
		choose: 'Choose…',
		paidFor: 'Paid for',
		notes: 'Notes',
		saveDefault: 'Remember this split for next time',
		advanced: 'Advanced',
		recurrenceSet: 'Recurrence is set',
		recurrence: 'Repeat',
		recurrenceHelp: 'A new expense is added automatically each period.',
		rules: {
			NONE: 'Never',
			DAILY: 'Daily',
			WEEKLY: 'Weekly',
			MONTHLY: 'Monthly',
			YEARLY: 'Yearly'
		} as Record<RecurrenceRule, string>,
		next: (date: string) => `Next expense on ${date}.`,
		externalReference: 'External reference',
		copyExternalId: 'Copy ID',
		copied: 'Copied to the clipboard',
		copyFailed: "Couldn't copy. Select the text instead.",
		delete: 'Delete',
		deleteTitle: 'Delete this expense?',
		deleteDescription: 'It is removed from the group and from everyone’s balances.',
		cancel: 'Cancel',
		failed: 'The expense could not be saved. Check your connection and try again.',
		decimals: (digits: number) =>
			digits === 0 ? 'This currency has no decimals.' : `Use at most ${digits} decimals.`,
		errors: {
			min2: 'Use at least 2 characters.',
			max200: 'Use at most 200 characters.',
			max5000: 'Use at most 5,000 characters.',
			max100: 'That is too many.',
			invalidDate: 'Enter a valid date.',
			amountRequired: 'Enter an amount.',
			invalidNumber: 'Enter a number.',
			amountTenMillion: 'The amount can be at most 10,000,000.',
			amountNotZero: 'The amount cannot be 0.',
			paidByRequired: 'Choose who paid.',
			paidForMin1: 'Choose at least one participant.',
			duplicateParticipant: 'A participant is listed twice.',
			noZeroShares: 'Every participant in the split needs a share above 0.',
			amountSum: 'The amounts must add up to the total.',
			percentageSum: 'The percentages must add up to 100 %.',
			sharesTooLarge: 'The shares add up to too much.',
			ratePositive: 'The rate must be above 0.',
			taken: 'This expense was already saved.',
			invalid: 'Check this field.'
		} as Record<string, string>,
		blankTitle: 'Enter a title.'
	};

	const NONE = '__none__';

	async function copyExternalId(id: string) {
		try {
			await navigator.clipboard.writeText(id);
			toast.success(t.copied);
		} catch {
			toast.error(t.copyFailed);
		}
	}

	// Seeded once; later changes to the props do not reset what the user typed.
	let draft = $state<ExpenseDraft>(untrack(() => initial));
	let advancedOpen = $state(untrack(() => initial.recurrenceRule !== 'NONE'));
	let errors = $state<FieldErrors>({});
	let submitFailed = $state(false);
	let submitting = $state(false);
	let confirmDelete = $state(false);
	let form = $state<HTMLFormElement | null>(null);

	const context = $derived({ currency, formatLocale: formatPrefs.formatLocale });
	const schema = $derived(expenseFormSchema(context));
	const names = $derived(new Map(participants.map((p) => [p.id, p.name])));
	const categoryGroups = $derived(
		Map.groupBy(
			[...categories].sort((a, b) => a.sort_order - b.sort_order),
			(category) => category.grouping
		)
	);
	const categoryName = $derived(categories.find((c) => c.id === draft.category)?.name);
	const next = $derived(
		draft.recurrenceRule === 'NONE' ? null : nextOccurrence(draft.expenseDate, draft.recurrenceRule)
	);

	function message(path: string): string | undefined {
		const key = errors[path];
		if (!key) return undefined;
		if (path === 'title' && key === 'min2' && draft.title.trim() === '') return t.blankTitle;
		if (key === 'tooManyDecimals') return t.decimals(currency.decimal_digits);
		return t.errors[key] ?? t.errors.invalid;
	}

	// A row's error is reported by position among the included rows, which is how the schema
	// and the server see `paidFor`.
	function rowMessage(index: number): string | undefined {
		return message(`paidFor.${index}.shares`) ?? message(`paidFor.${index}.participant`);
	}

	// Server paths use the route's names; the form's are its own.
	const FIELD_ALIASES: Record<string, string> = {
		recurrence: 'recurrenceRule',
		recurrence_rule: 'recurrenceRule'
	};

	function showErrors(raw: FieldErrors) {
		const next: FieldErrors = {};
		for (const [path, key] of Object.entries(raw)) {
			const [head, ...rest] = path.split('.');
			next[[FIELD_ALIASES[head] ?? head, ...rest].join('.')] ??= key;
		}
		errors = next;
		if (Object.keys(next).some((path) => path.startsWith('recurrenceRule'))) advancedOpen = true;
		queueMicrotask(() => form?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
	}

	const clearError = (event: Event) => {
		const id = (event.target as HTMLElement | null)?.id ?? '';
		const path = {
			'expense-title': 'title',
			'expense-date': 'expenseDate',
			'expense-amount': 'amount',
			'expense-notes': 'notes'
		}[id];
		if (path && path in errors) delete errors[path];
		if (id.startsWith('shares-') || id.startsWith('paid-for-') || id.startsWith('split-mode-')) {
			for (const key of Object.keys(errors)) if (key.startsWith('paidFor')) delete errors[key];
		}
	};

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const parsed = schema.safeParse(draftInput(draft));
		if (!parsed.success) {
			showErrors(fieldErrors(parsed.error));
			return;
		}
		errors = {};
		submitFailed = false;
		submitting = true;
		try {
			const serverErrors = await onsubmit(parsed.data);
			if (serverErrors) showErrors(serverErrors);
		} catch {
			submitFailed = true;
		} finally {
			submitting = false;
		}
	}
</script>

<form
	bind:this={form}
	class="flex flex-col gap-6"
	novalidate
	onsubmit={submit}
	oninput={clearError}
	onchange={clearError}
>
	<FormField id="expense-title" label={t.title} error={message('title')}>
		{#snippet children({ id, invalid, describedBy })}
			<Input
				{id}
				bind:value={draft.title}
				placeholder={t.titlePlaceholder}
				autocomplete="off"
				aria-invalid={invalid}
				aria-describedby={describedBy}
			/>
		{/snippet}
	</FormField>

	<div class="grid gap-4 sm:grid-cols-2">
		<FormField id="expense-amount" label={t.amount} error={message('amount')}>
			{#snippet children({ id, invalid, describedBy })}
				<MoneyInput {id} bind:value={draft.amount} {currency} {invalid} {describedBy} />
			{/snippet}
		</FormField>
		<FormField id="expense-date" label={t.date} error={message('expenseDate')}>
			{#snippet children({ id, invalid, describedBy })}
				<Input
					{id}
					type="date"
					bind:value={draft.expenseDate}
					aria-invalid={invalid}
					aria-describedby={describedBy}
				/>
			{/snippet}
		</FormField>
	</div>

	<!-- Slot: original amount and conversion rate (bananasplit#40). -->

	<div class="flex items-start gap-3">
		<Checkbox id="expense-reimbursement" bind:checked={draft.isReimbursement} class="mt-0.5" />
		<div class="grid gap-1">
			<Label for="expense-reimbursement">{t.reimbursement}</Label>
			<p class="text-sm text-muted-foreground">{t.reimbursementHelp}</p>
		</div>
	</div>

	<div class="grid gap-4 sm:grid-cols-2">
		<FormField id="expense-category" label={t.category} error={message('category')}>
			{#snippet children({ id, invalid, describedBy })}
				<Select.Root
					type="single"
					value={draft.category || NONE}
					onValueChange={(value) => (draft.category = value === NONE ? '' : value)}
				>
					<Select.Trigger {id} class="w-full" aria-invalid={invalid} aria-describedby={describedBy}>
						{categoryName ?? t.noCategory}
					</Select.Trigger>
					<Select.Content>
						<Select.Item value={NONE} label={t.noCategory} />
						{#each categoryGroups as [grouping, items] (grouping)}
							<Select.Group>
								<Select.GroupHeading>{grouping}</Select.GroupHeading>
								{#each items as category (category.id)}
									<Select.Item value={category.id} label={category.name} />
								{/each}
							</Select.Group>
						{/each}
					</Select.Content>
				</Select.Root>
			{/snippet}
		</FormField>
		<!-- Slot: "Suggest category" from the title (bananasplit#42). -->

		<FormField id="expense-paid-by" label={t.paidBy} error={message('paidBy')}>
			{#snippet children({ id, invalid, describedBy })}
				<Select.Root type="single" bind:value={draft.paidBy}>
					<Select.Trigger {id} class="w-full" aria-invalid={invalid} aria-describedby={describedBy}>
						{names.get(draft.paidBy) ?? t.choose}
					</Select.Trigger>
					<Select.Content>
						{#each participants as participant (participant.id)}
							<Select.Item value={participant.id} label={participant.name} />
						{/each}
					</Select.Content>
				</Select.Root>
			{/snippet}
		</FormField>
	</div>

	<fieldset
		class="flex flex-col gap-3"
		aria-describedby={errors.paidFor ? 'paid-for-error' : undefined}
	>
		<legend class="mb-1 text-sm font-medium">{t.paidFor}</legend>
		<SplitEditor bind:draft {expenseId} {currency} {participants} errorAt={rowMessage} />
		{#if message('paidFor')}
			<p id="paid-for-error" role="alert" class="text-sm text-destructive">{message('paidFor')}</p>
		{/if}
		<div class="flex items-center gap-2">
			<Checkbox id="expense-save-default" bind:checked={draft.saveDefaultSplittingOptions} />
			<Label for="expense-save-default">{t.saveDefault}</Label>
		</div>
	</fieldset>

	<FormField id="expense-notes" label={t.notes} error={message('notes')}>
		{#snippet children({ id, invalid, describedBy })}
			<Textarea
				{id}
				bind:value={draft.notes}
				rows={3}
				aria-invalid={invalid}
				aria-describedby={describedBy}
			/>
		{/snippet}
	</FormField>

	<!-- Slot: documents (bananasplit#41). -->

	<Collapsible.Root bind:open={advancedOpen} class="rounded-md border">
		<Collapsible.Trigger
			class="flex w-full items-center gap-2 p-3 text-sm font-medium"
			data-testid="advanced-trigger"
		>
			{t.advanced}
			{#if draft.recurrenceRule !== 'NONE' && !advancedOpen}
				<span class="size-2 rounded-full bg-primary" data-testid="advanced-dot"></span>
				<span class="sr-only">{t.recurrenceSet}</span>
			{/if}
			<ChevronDown
				class="ml-auto size-4 text-muted-foreground transition-transform {advancedOpen
					? 'rotate-180'
					: ''}"
			/>
		</Collapsible.Trigger>
		<Collapsible.Content class="flex flex-col gap-3 px-3 pb-3">
			<FormField
				id="expense-recurrence"
				label={t.recurrence}
				description={t.recurrenceHelp}
				error={message('recurrenceRule')}
			>
				{#snippet children({ id, invalid, describedBy })}
					<Select.Root type="single" bind:value={draft.recurrenceRule}>
						<Select.Trigger
							{id}
							class="w-full sm:w-56"
							aria-invalid={invalid}
							aria-describedby={describedBy}
						>
							{t.rules[draft.recurrenceRule]}
						</Select.Trigger>
						<Select.Content>
							{#each RECURRENCE_RULES as rule (rule)}
								<Select.Item value={rule} label={t.rules[rule]} />
							{/each}
						</Select.Content>
					</Select.Root>
				{/snippet}
			</FormField>
			{#if next}
				<p class="text-sm text-muted-foreground" data-testid="next-occurrence">
					{t.next(formatDateOnly(next, formatPrefs.formatLocale ?? 'en', { dateStyle: 'medium' }))}
				</p>
			{/if}
		</Collapsible.Content>
	</Collapsible.Root>

	{#if externalReference}
		<p class="flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground">
			<span data-testid="external-reference">
				{t.externalReference}: {externalReference.source
					? `${externalReference.source} · ${externalReference.id}`
					: externalReference.id}
			</span>
			<Button
				type="button"
				variant="ghost"
				size="sm"
				data-testid="copy-external-reference"
				onclick={() => copyExternalId(externalReference.id)}
			>
				<Copy />
				{t.copyExternalId}
			</Button>
		</p>
	{/if}

	{#if submitFailed}<InlineError message={t.failed} />{/if}

	<div
		class="sticky bottom-0 z-10 -mx-4 flex items-center gap-2 border-t bg-background/95 px-4 py-3 backdrop-blur sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:px-0 sm:py-0"
	>
		<Button type="submit" size="lg" disabled={submitting}>
			{#if submitting}<Spinner />{/if}
			{submitLabel}
		</Button>
		<Button variant="outline" size="lg" href={cancelHref}>{t.cancel}</Button>
		{#if ondelete}
			<Button
				type="button"
				variant="destructive"
				size="lg"
				class="ml-auto"
				disabled={submitting}
				onclick={() => (confirmDelete = true)}
			>
				{t.delete}
			</Button>
		{/if}
	</div>
</form>

{#if ondelete}
	<ConfirmDialog
		bind:open={confirmDelete}
		title={t.deleteTitle}
		description={t.deleteDescription}
		confirmLabel={t.delete}
		onConfirm={ondelete}
	/>
{/if}
