<script lang="ts" module>
	import type { FieldErrors } from '#lib/form-errors.js';
	import type { GroupFormValues } from '#lib/schemas.js';

	export type GroupFormInitial = {
		name: string;
		information: string;
		currency: string;
		currencyCode: string;
		participants: { id?: string; name: string }[];
		/** Index of the user's own participant; leave out to hide the "this is me" choice. */
		me?: number;
	};

	/** Resolves with field errors (keys by path) to show them, or nothing when done. */
	export type GroupFormSubmit = (
		values: GroupFormValues,
		me: number | null
	) => Promise<FieldErrors | void>;
</script>

<script lang="ts">
	import { untrack } from 'svelte';
	import FormField from '#lib/components/app/form-field.svelte';
	import OnlineOnly from '#lib/components/app/online-only.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import { Textarea } from '#lib/components/ui/textarea/index.js';
	import { fieldErrors } from '#lib/form-errors.js';
	import { GROUP_PARTICIPANTS } from '#lib/rules.js';
	import { groupFormSchema } from '#lib/schemas.js';
	import CurrencySelect from './currency-select.svelte';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { TriangleAlert } from '@lucide/svelte';
	import ParticipantsEditor, { participantRow, type RowNote } from './participants-editor.svelte';

	/** Create and edit form for a group (bananasplit#18, reused by group settings). */
	let {
		initial,
		submitLabel,
		onsubmit,
		noteFor,
		currencyWarning
	}: {
		initial: GroupFormInitial;
		submitLabel: string;
		onsubmit: GroupFormSubmit;
		/** Status chips under existing participants (group settings). */
		noteFor?: (row: { id?: string; name: string }) => RowNote | undefined;
		/** Shown while the currency differs from the one the form started with. */
		currencyWarning?: string;
	} = $props();

	const t = {
		name: 'Group name',
		namePlaceholder: 'e.g. Summer in Lisbon',
		information: 'Information',
		informationHelp: 'Optional notes everyone in the group can see, like dates or bank details.',
		currency: 'Currency',
		currencyHelp: 'Expenses are entered and balances shown in this currency.',
		symbol: 'Currency symbol',
		symbolHelp: 'Up to 5 characters, like kr or 🪙.',
		errors: {
			min1: 'Enter at least 1 character.',
			min2: 'Use at least 2 characters.',
			max5: 'Use at most 5 characters.',
			max50: 'Use at most 50 characters.',
			max10000: 'Use at most 10,000 characters.',
			max100: `A group can have at most ${GROUP_PARTICIPANTS.max} participants.`,
			currencyCode: 'Pick a currency from the list.',
			duplicateParticipantName: 'Another participant already has this name.',
			meRequired: 'Choose which participant is you.',
			participantInUse:
				'A participant you removed has expenses, so it cannot be removed. Add them back and save again.',
			participantLinked:
				'A participant you removed is linked to an account, so it cannot be removed. Add them back and save again.',
			participantGone:
				'Someone else removed this participant. Reload the page to see the current list.',
			invalid: 'Check this field.'
		} as Record<string, string>,
		// The same key means something different on some fields.
		fieldErrors: {
			participants: { min1: 'Add at least one participant.' },
			currency: { min1: 'Enter a symbol.' }
		} as Record<string, Record<string, string>>,
		// A too-short field that is blank gets a plainer message.
		blank: {
			name: 'Enter a group name.',
			currency: 'Enter a symbol.',
			row: 'Enter a name.'
		} as Record<string, string>
	};

	// Seeded once from `initial`; later changes to the prop do not reset what the user typed.
	const seed = untrack(() => initial);
	let name = $state(seed.name);
	let information = $state(seed.information);
	let currency = $state(seed.currency);
	let currencyCode = $state(seed.currencyCode);
	const seedRows = seed.participants.map((p) => participantRow(p.name, p.id));
	let rows = $state(seedRows);
	let meKey = $state(
		seed.me === undefined ? undefined : (seedRows[seed.me]?.key ?? seedRows[0]?.key)
	);

	const startCurrency = { currency: seed.currency, code: seed.currencyCode };
	const currencyChanged = $derived(
		currencyCode !== startCurrency.code || currency !== startCurrency.currency
	);

	let errors = $state<FieldErrors>({});
	let submitting = $state(false);

	// Participant errors are keyed by row (`row:<key>`) rather than index, so they stay with their
	// row when rows are reordered or removed.
	function setErrors(raw: FieldErrors) {
		const next: FieldErrors = {};
		for (const [path, key] of Object.entries(raw)) {
			const match = /^participants\.(\d+)(?:\.(?:name|id))?$/.exec(path);
			const row = match ? rows[Number(match[1])] : undefined;
			next[row ? `row:${row.key}` : path] ??= key;
		}
		errors = next;
	}

	function valueAt(path: string): string | undefined {
		if (path === 'name') return name;
		if (path === 'currency') return currency;
		if (path.startsWith('row:')) return rows.find((r) => `row:${r.key}` === path)?.name;
	}

	function message(path: string): string | undefined {
		const key = errors[path];
		if (!key) return undefined;
		if ((key === 'min1' || key === 'min2') && valueAt(path)?.trim() === '') {
			const blank = t.blank[path.startsWith('row:') ? 'row' : path];
			if (blank) return blank;
		}
		return t.fieldErrors[path]?.[key] ?? t.errors[key] ?? t.errors.invalid;
	}

	// Editing a field clears its error; the rest stay until the next submit.
	const fieldOf: Record<string, string> = {
		'group-name': 'name',
		'group-symbol': 'currency',
		'group-information': 'information'
	};
	function clearError(event: Event) {
		const id = (event.target as HTMLElement | null)?.id ?? '';
		const path = fieldOf[id] ?? (id.endsWith('-name') ? `row:${id.slice(0, -'-name'.length)}` : '');
		if (path in errors) delete errors[path];
	}

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const parsed = groupFormSchema.safeParse({
			name,
			information,
			currency,
			currencyCode,
			participants: rows.map(({ id, name }) => (id ? { id, name } : { name }))
		});
		if (!parsed.success) {
			setErrors(fieldErrors(parsed.error));
			focusFirstError();
			return;
		}
		errors = {};
		submitting = true;
		try {
			const me = meKey === undefined ? null : rows.findIndex((r) => r.key === meKey);
			const serverErrors = await onsubmit(parsed.data, me === -1 ? null : me);
			if (serverErrors) {
				setErrors(serverErrors);
				focusFirstError();
			}
		} finally {
			submitting = false;
		}
	}

	let form = $state<HTMLFormElement | null>(null);
	function focusFirstError() {
		queueMicrotask(() => form?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
	}
</script>

<form
	bind:this={form}
	class="flex flex-col gap-6"
	novalidate
	onsubmit={submit}
	oninput={clearError}
>
	<FormField id="group-name" label={t.name} error={message('name')}>
		{#snippet children({ id, invalid, describedBy })}
			<Input
				{id}
				bind:value={name}
				placeholder={t.namePlaceholder}
				autocomplete="off"
				aria-invalid={invalid}
				aria-describedby={describedBy}
			/>
		{/snippet}
	</FormField>

	<div class="grid gap-4 sm:grid-cols-[2fr_1fr]">
		<FormField
			id="group-currency"
			label={t.currency}
			description={t.currencyHelp}
			error={message('currencyCode')}
		>
			{#snippet children({ id, invalid, describedBy })}
				<CurrencySelect
					{id}
					bind:code={currencyCode}
					{invalid}
					{describedBy}
					onchange={(c) => {
						if (c.code) currency = c.symbol;
					}}
				/>
			{/snippet}
		</FormField>
		{#if !currencyCode}
			<FormField
				id="group-symbol"
				label={t.symbol}
				description={t.symbolHelp}
				error={message('currency')}
			>
				{#snippet children({ id, invalid, describedBy })}
					<Input
						{id}
						bind:value={currency}
						autocomplete="off"
						aria-invalid={invalid}
						aria-describedby={describedBy}
					/>
				{/snippet}
			</FormField>
		{/if}
	</div>

	{#if currencyWarning && currencyChanged}
		<Alert.Root>
			<TriangleAlert />
			<Alert.Description>{currencyWarning}</Alert.Description>
		</Alert.Root>
	{/if}

	<ParticipantsEditor
		bind:rows
		bind:meKey
		{noteFor}
		errorAt={(i) => message(`row:${rows[i]?.key}`)}
		error={message('participants') ?? message('me')}
	/>

	<FormField
		id="group-information"
		label={t.information}
		description={t.informationHelp}
		error={message('information')}
	>
		{#snippet children({ id, invalid, describedBy })}
			<Textarea
				{id}
				bind:value={information}
				rows={3}
				aria-invalid={invalid}
				aria-describedby={describedBy}
			/>
		{/snippet}
	</FormField>

	<div>
		<OnlineOnly reason="Saving a group needs a connection." note>
			{#snippet children({ disabled })}
				<Button type="submit" size="lg" disabled={submitting || disabled}>
					{#if submitting}<Spinner />{/if}
					{submitLabel}
				</Button>
			{/snippet}
		</OnlineOnly>
	</div>
</form>
