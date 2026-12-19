<script lang="ts" module>
	import { m, mTry } from '#lib/i18n/index.svelte.js';
	import type { FieldErrors } from '#lib/form-errors.js';
	import type { ExpenseFormValues } from '#lib/schemas.js';

	/** Resolves with field errors (keyed by path) to show them, or nothing when done. */
	export type ExpenseFormSubmit = (
		values: ExpenseFormValues,
		meta: ExpenseFormMeta
	) => Promise<FieldErrors | void>;

	/** What the form knows about the values that the values themselves do not say. */
	export type ExpenseFormMeta = {
		/** Where the exchange rate came from; null for an expense in the group currency. */
		rateSource: RateSource | null;
	};
</script>

<script lang="ts">
	import { ChevronDown, Copy, Sparkles } from '@lucide/svelte';
	import { onDestroy, onMount, untrack } from 'svelte';
	import { toast } from 'svelte-sonner';
	import CategorySelect from './category-select.svelte';
	import ConfirmDialog from '#lib/components/app/confirm-dialog.svelte';
	import DateInput from '#lib/components/app/date-input.svelte';
	import ExpenseDocumentsInput from '#lib/components/documents/expense-documents-input.svelte';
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
	import { copyText } from '#lib/clipboard.js';
	import { config } from '#lib/config.svelte.js';
	import { getCurrency, type Currency } from '#lib/currency.js';
	import type { CategoryRow, DocumentRow } from '#lib/db/types.js';
	import { fieldErrors } from '#lib/form-errors.js';
	import { formatPrefs } from '#lib/format-prefs.svelte.js';
	import { plannedPurgeDay } from '#lib/groups/deleted-expenses.js';
	import { draftInput, withForeignCauses, type ExpenseDraft } from '#lib/groups/expense-draft.js';
	import {
		buildCategoryIndex,
		suggestCategory,
		type HistoryExpense
	} from '#lib/groups/category-suggestion.js';
	import { visibleCategories, visibleHistory } from '#lib/groups/category-visibility.js';
	import { frequentCategories } from '#lib/groups/frequent-categories.js';
	import { formatMoney, parseMoneyInput } from '#lib/money.js';
	import { expenseFormSchema } from '#lib/schemas.js';
	import ForeignCurrency from './foreign-currency.svelte';
	import RecurrenceFields from './recurrence-fields.svelte';
	import type { RateSource } from '#lib/rates/rate-cache.js';
	import SplitEditor from './split-editor.svelte';

	/** Create and edit form for an expense (bananasplit#31). */
	let {
		initial,
		expenseId,
		groupId,
		documents = [],
		currency,
		participants,
		categories,
		hiddenCategories = [],
		history = [],
		suggestCategories = true,
		showFrequentCategories = true,
		submitLabel,
		cancelHref,
		focusTitle = false,
		externalReference,
		onsubmit,
		ondelete
	}: {
		initial: ExpenseDraft;
		/** The id the expense is saved under: the split preview is seeded with it. */
		expenseId: string;
		groupId: string;
		/** The documents the expense already has. */
		documents?: readonly DocumentRow[];
		currency: Currency;
		participants: readonly { id: string; name: string }[];
		categories: readonly CategoryRow[];
		/** Ids the group leaves out of the picker; the expense's own category stays. */
		hiddenCategories?: readonly string[];
		/** The group's earlier expenses, which the category suggestion learns from. */
		history?: readonly HistoryExpense[];
		/** The user's switches for this group (bananasplit#155): fill the category in from the title. */
		suggestCategories?: boolean;
		/** The user's switch for this group: offer the "Frequently used" categories. */
		showFrequentCategories?: boolean;
		submitLabel: string;
		cancelHref: string;
		/** Puts the cursor in the title on load, on devices with a mouse or keyboard (not on phones). */
		focusTitle?: boolean;
		externalReference?: { source: string; id: string } | null;
		onsubmit: ExpenseFormSubmit;
		ondelete?: () => Promise<unknown>;
	} = $props();

	const SUGGEST_DELAY_MS = 400;

	async function copyExternalId(id: string) {
		if (await copyText(id)) toast.success(m('ExpenseForm.copied'));
		else toast.error(m('ExpenseForm.copyFailed'));
	}

	// Seeded once; later changes to the props do not reset what the user typed.
	let draft = $state<ExpenseDraft>(untrack(() => initial));
	let advancedOpen = $state(
		untrack(() => initial.recurrenceRule !== 'NONE' || initial.foreign.currency !== '')
	);
	let errors = $state<FieldErrors>({});
	let submitFailed = $state(false);
	let submitting = $state(false);
	let documentsBusy = $state(false);
	let rateSource = $state<RateSource | null>(null);
	let confirmDelete = $state(false);
	let form = $state<HTMLFormElement | null>(null);
	// A category the user picked is never replaced; one that was suggested follows the title.
	let categoryChosen = $state(untrack(() => initial.category !== ''));
	let categorySuggested = $state(false);
	let suggestTimer: ReturnType<typeof setTimeout> | undefined;

	const context = $derived({ currency, formatLocale: formatPrefs.formatLocale });
	const schema = $derived(expenseFormSchema(context));
	const names = $derived(new Map(participants.map((p) => [p.id, p.name])));
	const keepCategories = $derived([untrack(() => initial.category), draft.category]);
	const offered = $derived(visibleCategories(categories, hiddenCategories, keepCategories));
	const evidence = $derived(visibleHistory(history, hiddenCategories));
	const categoryIndex = $derived(buildCategoryIndex(evidence));
	const frequent = $derived(
		showFrequentCategories
			? frequentCategories(evidence).flatMap((id) => offered.find((c) => c.id === id) ?? [])
			: []
	);
	// The one amount field (bananasplit#197): an expense in another currency is typed in it and its
	// group amount follows; a reimbursement is always typed in the group currency and the amount to
	// transfer follows. Either way the other amount shows under the field.
	const other = $derived(draft.foreign.currency ? getCurrency(draft.foreign.currency) : null);
	const typedInOther = $derived(other !== null && !draft.isReimbursement);
	const convertedLine = $derived.by(() => {
		if (!other) return undefined;
		const [text, shownIn] = typedInOther ? [draft.amount, currency] : [draft.foreign.amount, other];
		const parsed = parseMoneyInput(text, shownIn, { formatLocale: formatPrefs.formatLocale });
		if (!parsed.ok) {
			return typedInOther
				? m('ExpenseForm.foreign.inGroupPending')
				: m('ExpenseForm.foreign.toPayPending');
		}
		const amount = formatMoney(parsed.amount, shownIn, formatPrefs.moneyOptions);
		return typedInOther
			? m('ExpenseForm.foreign.inGroup', { amount })
			: m('ExpenseForm.foreign.toPay', { amount });
	});

	function onTitleInput() {
		if (categoryChosen || !suggestCategories) return;
		clearTimeout(suggestTimer);
		suggestTimer = setTimeout(suggestFromHistory, SUGGEST_DELAY_MS);
	}

	function suggestFromHistory() {
		if (categoryChosen) return;
		const hit = suggestCategory(categoryIndex, draft.title);
		if (hit) {
			draft.category = hit.categoryId;
			categorySuggested = true;
		} else if (categorySuggested) {
			draft.category = '';
			categorySuggested = false;
		}
	}

	function chooseCategory(value: string) {
		clearTimeout(suggestTimer);
		categoryChosen = true;
		categorySuggested = false;
		draft.category = value;
	}

	onDestroy(() => clearTimeout(suggestTimer));

	onMount(() => {
		if (focusTitle && matchMedia('(pointer: fine)').matches) {
			document.getElementById('expense-title')?.focus();
		}
	});

	function message(path: string): string | undefined {
		const key = errors[path];
		if (!key) return undefined;
		if (path === 'title' && key === 'min2' && draft.title.trim() === '')
			return m('ExpenseForm.blankTitle');
		if (key === 'tooManyDecimals')
			return m('ExpenseForm.decimals', { digits: currency.decimal_digits });
		return mTry(`ExpenseForm.errors.${key}`) ?? m('ExpenseForm.errors.invalid');
	}

	// A row's error is reported by position among the included rows, which is how the schema
	// and the server see `paidFor`.
	function rowMessage(index: number): string | undefined {
		return message(`paidFor.${index}.shares`) ?? message(`paidFor.${index}.participant`);
	}

	// Server paths use the route's names; the form's are its own.
	const FIELD_ALIASES: Record<string, string> = {
		recurrence: 'recurrenceRule',
		recurrence_rule: 'recurrenceRule',
		'recurrence.endDate': 'recurrenceEndDate'
	};

	const ADVANCED_FIELDS = /^(recurrenceRule|recurrenceEndDate|originalCurrency|conversionRate)/;

	function showErrors(raw: FieldErrors) {
		const next: FieldErrors = {};
		for (const [path, key] of Object.entries(raw)) {
			const [head, ...rest] = path.split('.');
			const field = FIELD_ALIASES[path] ?? [FIELD_ALIASES[head] ?? head, ...rest].join('.');
			next[field] ??= key;
		}
		errors = next;
		if (Object.keys(next).some((path) => ADVANCED_FIELDS.test(path))) advancedOpen = true;
		queueMicrotask(() => form?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
	}

	const clearError = (event: Event) => {
		const id = (event.target as HTMLElement | null)?.id ?? '';
		const path = {
			'expense-title': 'title',
			'expense-date': 'expenseDate',
			'expense-original-currency': 'originalCurrency',
			'expense-rate': 'conversionRate',
			'expense-notes': 'notes',
			'expense-recurrence-end': 'recurrenceEndDate'
		}[id];
		if (path && path in errors) delete errors[path];
		if (id === 'expense-amount') {
			delete errors.amount;
			delete errors.originalAmount;
		}
		if (id.startsWith('shares-') || id.startsWith('paid-for-') || id.startsWith('split-mode-')) {
			for (const key of Object.keys(errors)) if (key.startsWith('paidFor')) delete errors[key];
		}
	};

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const parsed = schema.safeParse(draftInput(draft));
		if (!parsed.success) {
			showErrors(withForeignCauses(draft, fieldErrors(parsed.error)));
			return;
		}
		errors = {};
		submitFailed = false;
		submitting = true;
		try {
			const serverErrors = await onsubmit(parsed.data, {
				rateSource: parsed.data.originalCurrency ? rateSource : null
			});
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
	<FormField id="expense-title" label={m('ExpenseForm.title')} error={message('title')}>
		{#snippet children({ id, invalid, describedBy })}
			<Input
				{id}
				bind:value={draft.title}
				oninput={onTitleInput}
				placeholder={m('ExpenseForm.titlePlaceholder')}
				autocomplete="off"
				aria-invalid={invalid}
				aria-describedby={describedBy}
			/>
		{/snippet}
	</FormField>

	<div class="grid gap-4 sm:grid-cols-2">
		<FormField
			id="expense-amount"
			label={m('ExpenseForm.amountField.label')}
			description={convertedLine}
			error={message('originalAmount') ?? message('amount')}
		>
			{#snippet children({ id, invalid, describedBy })}
				{#if typedInOther && other}
					<MoneyInput
						{id}
						bind:value={draft.foreign.amount}
						currency={other}
						{invalid}
						{describedBy}
					/>
				{:else}
					<MoneyInput {id} bind:value={draft.amount} {currency} {invalid} {describedBy} />
				{/if}
			{/snippet}
		</FormField>
		<FormField id="expense-date" label={m('ExpenseForm.date')} error={message('expenseDate')}>
			{#snippet children({ id, invalid, describedBy })}
				<DateInput {id} bind:value={draft.expenseDate} {invalid} {describedBy} />
			{/snippet}
		</FormField>
	</div>

	<div class="grid gap-4 sm:grid-cols-2">
		<FormField
			id="expense-category"
			label={m('ExpenseForm.categoryField.label')}
			error={message('category')}
		>
			{#snippet children({ id, invalid, describedBy })}
				<CategorySelect
					{id}
					value={draft.category}
					categories={offered}
					{frequent}
					onchange={chooseCategory}
					{invalid}
					describedBy={[describedBy, categorySuggested && 'expense-category-suggested']
						.filter(Boolean)
						.join(' ') || undefined}
					highlight={categorySuggested}
				/>
				{#if categorySuggested}
					<p
						id="expense-category-suggested"
						role="status"
						class="inline-flex w-fit items-center gap-1.5 rounded-full bg-accent px-2.5 py-1 text-sm font-medium text-accent-foreground"
						data-testid="category-suggested"
					>
						<Sparkles class="size-3.5" aria-hidden="true" />
						{m('ExpenseForm.categoryField.suggested')}
					</p>
				{/if}
			{/snippet}
		</FormField>

		<FormField
			id="expense-paid-by"
			label={m('ExpenseForm.Expense.paidByField.label')}
			error={message('paidBy')}
		>
			{#snippet children({ id, invalid, describedBy })}
				<Select.Root type="single" bind:value={draft.paidBy}>
					<Select.Trigger {id} class="w-full" aria-invalid={invalid} aria-describedby={describedBy}>
						{names.get(draft.paidBy) ?? m('ExpenseForm.choose')}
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

	<div class="flex items-start gap-3">
		<Checkbox id="expense-reimbursement" bind:checked={draft.isReimbursement} class="mt-0.5" />
		<div class="grid gap-1">
			<Label for="expense-reimbursement">{m('ExpenseForm.isReimbursementField.label')}</Label>
			<p class="text-sm text-muted-foreground">{m('ExpenseForm.reimbursementHelp')}</p>
		</div>
	</div>

	<fieldset
		class="flex flex-col gap-3"
		aria-describedby={errors.paidFor ? 'paid-for-error' : undefined}
	>
		<legend class="mb-1 text-sm font-medium">{m('ExpenseForm.Expense.paidFor.title')}</legend>
		<SplitEditor bind:draft {expenseId} {currency} {participants} errorAt={rowMessage} />
		{#if message('paidFor')}
			<p id="paid-for-error" role="alert" class="text-sm text-destructive">{message('paidFor')}</p>
		{/if}
		<div class="flex items-center gap-2">
			<Checkbox id="expense-save-default" bind:checked={draft.saveDefaultSplittingOptions} />
			<Label for="expense-save-default">{m('ExpenseForm.saveDefault')}</Label>
		</div>
	</fieldset>

	<FormField id="expense-notes" label={m('ExpenseForm.notesField.label')} error={message('notes')}>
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

	{#if config.current.enableExpenseDocuments}
		<ExpenseDocumentsInput
			{groupId}
			bind:ids={draft.carried.documents}
			known={documents}
			bind:busy={documentsBusy}
		/>
	{/if}

	<Collapsible.Root bind:open={advancedOpen} class="rounded-md border">
		<Collapsible.Trigger
			class="flex w-full items-center gap-2 p-3 text-sm font-medium"
			data-testid="advanced-trigger"
		>
			{m('ExpenseForm.advanced')}
			{#if (draft.recurrenceRule !== 'NONE' || draft.foreign.currency !== '') && !advancedOpen}
				<span class="size-2 rounded-full bg-primary" data-testid="advanced-dot"></span>
				{#if draft.recurrenceRule !== 'NONE'}
					<span class="sr-only">{m('ExpenseForm.recurrenceSet')}</span>
				{/if}
				{#if draft.foreign.currency !== ''}
					<span class="sr-only">{m('ExpenseForm.foreignSet')}</span>
				{/if}
			{/if}
			<ChevronDown
				class="ms-auto size-4 text-muted-foreground transition-transform {advancedOpen
					? 'rotate-180'
					: ''}"
			/>
		</Collapsible.Trigger>
		<!-- Kept mounted while collapsed: the other-currency block converts the amount and looks up
		     the rate when the date changes. -->
		<Collapsible.Content
			forceMount
			class="flex flex-col gap-3 px-3 pt-2 pb-3 data-[state=closed]:hidden"
		>
			<!-- A legend would sit on the border; a labelled group keeps the title inside the box. -->
			<div
				role="group"
				aria-labelledby="expense-foreign-title"
				class="flex flex-col gap-3 rounded-md border bg-muted/40 p-3"
			>
				<p id="expense-foreign-title" class="font-semibold">
					{m('ExpenseForm.sections.currency')}
				</p>
				<ForeignCurrency bind:draft bind:rateSource {currency} {message} direct />
			</div>
			<div
				role="group"
				aria-labelledby="expense-recurrence-title"
				class="flex flex-col gap-3 rounded-md border bg-muted/40 p-3"
			>
				<p id="expense-recurrence-title" class="font-semibold">
					{m('ExpenseForm.sections.repeat')}
				</p>
				<RecurrenceFields bind:draft {message} />
			</div>
		</Collapsible.Content>
	</Collapsible.Root>

	{#if externalReference}
		<p class="flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground">
			<span data-testid="external-reference">
				{m('ExpenseForm.externalReference')}: {externalReference.source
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
				{m('ExpenseForm.copyExternalId')}
			</Button>
		</p>
	{/if}

	{#if submitFailed}<InlineError message={m('ExpenseForm.failed')} />{/if}

	<div
		class="sticky bottom-0 z-10 -mx-4 flex items-center gap-2 border-t bg-background/95 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:px-0 sm:py-0"
	>
		<Button type="submit" size="lg" disabled={submitting || documentsBusy}>
			{#if submitting}<Spinner />{/if}
			{submitLabel}
		</Button>
		<Button variant="outline" size="lg" href={cancelHref}>{m('GroupForm.Settings.cancel')}</Button>
		{#if ondelete}
			<Button
				type="button"
				variant="destructive"
				size="lg"
				class="ms-auto"
				disabled={submitting}
				onclick={() => (confirmDelete = true)}
			>
				{m('ExpenseForm.DeletePopup.label')}
			</Button>
		{/if}
	</div>
</form>

{#if ondelete}
	<ConfirmDialog
		bind:open={confirmDelete}
		title={m('ExpenseForm.DeletePopup.title')}
		description={m('ExpenseForm.deleteDescription', {
			date: formatPrefs.longDate(plannedPurgeDay(config.current.expenseDeletionGraceDays))
		})}
		confirmLabel={m('ExpenseForm.DeletePopup.label')}
		onConfirm={ondelete}
	/>
{/if}
