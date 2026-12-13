<script lang="ts" module>
	import { m, mTry } from '#lib/i18n/index.svelte.js';
	import type { FieldErrors } from '#lib/form-errors.js';
	import type { GroupFormValues } from '#lib/schemas.js';

	export type GroupFormInitial = {
		name: string;
		information: string;
		currency: string;
		currencyCode: string;
		participants?: { id?: string; name: string }[];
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
	import { GROUP_INFORMATION_MAX, GROUP_PARTICIPANTS } from '#lib/rules.js';
	import { groupDetailsSchema, groupFormSchema } from '#lib/schemas.js';
	import CurrencySelect from './currency-select.svelte';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { TriangleAlert } from '@lucide/svelte';
	import ParticipantsEditor, { participantRow } from './participants-editor.svelte';

	/** Create form for a group (bananasplit#18); group settings reuse it for the group's own fields. */
	let {
		initial,
		submitLabel,
		onsubmit,
		withParticipants = true,
		currencyWarning
	}: {
		initial: GroupFormInitial;
		submitLabel: string;
		onsubmit: GroupFormSubmit;
		/**
		 * Off for group settings, which edit the participants one request at a time. The submit
		 * then gets an empty participant list.
		 */
		withParticipants?: boolean;
		/** Shown while the currency differs from the one the form started with. */
		currencyWarning?: string;
	} = $props();

	// Seeded once from `initial`; later changes to the prop do not reset what the user typed.
	const seed = untrack(() => initial);
	let name = $state(seed.name);
	let information = $state(seed.information);
	let currency = $state(seed.currency);
	let currencyCode = $state(seed.currencyCode);
	const seedRows = (seed.participants ?? []).map((p) => participantRow(p.name, p.id));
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
			const blank = mTry(`GroupForm.blank.${path.startsWith('row:') ? 'row' : path}`);
			if (blank) return blank;
		}
		return (
			mTry(`GroupForm.fieldErrors.${path}.${key}`) ??
			mTry(`GroupForm.errors.${key}`, { max: GROUP_PARTICIPANTS.max }) ??
			m('GroupForm.errors.invalid')
		);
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
		const details = { name, information, currency, currencyCode };
		const parsed = withParticipants
			? groupFormSchema.safeParse({
					...details,
					participants: rows.map(({ id, name }) => (id ? { id, name } : { name }))
				})
			: groupDetailsSchema.safeParse(details);
		if (!parsed.success) {
			setErrors(fieldErrors(parsed.error));
			focusFirstError();
			return;
		}
		errors = {};
		submitting = true;
		try {
			const me = meKey === undefined ? null : rows.findIndex((r) => r.key === meKey);
			const serverErrors = await onsubmit(
				{ participants: [], ...parsed.data },
				me === -1 ? null : me
			);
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
	<FormField id="group-name" label={m('GroupForm.NameField.label')} error={message('name')}>
		{#snippet children({ id, invalid, describedBy })}
			<Input
				{id}
				bind:value={name}
				placeholder={m('GroupForm.namePlaceholder')}
				autocomplete="off"
				aria-invalid={invalid}
				aria-describedby={describedBy}
			/>
		{/snippet}
	</FormField>

	<div class="grid gap-4 sm:grid-cols-[2fr_1fr]">
		<FormField
			id="group-currency"
			label={m('GroupForm.currency')}
			description={m('GroupForm.currencyHelp')}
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
				label={m('GroupForm.CurrencyField.label')}
				description={m('GroupForm.symbolHelp')}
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

	{#if withParticipants}
		<ParticipantsEditor
			bind:rows
			bind:meKey
			errorAt={(i) => message(`row:${rows[i]?.key}`)}
			error={message('participants') ?? message('me')}
		/>
	{/if}

	<FormField
		id="group-information"
		label={m('Information.title')}
		description={m('GroupForm.informationHelp', {
			count: information.length,
			max: GROUP_INFORMATION_MAX
		})}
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
		<OnlineOnly reason={m('GroupForm.offline')} note>
			{#snippet children({ disabled })}
				<Button type="submit" size="lg" disabled={submitting || disabled}>
					{#if submitting}<Spinner />{/if}
					{submitLabel}
				</Button>
			{/snippet}
		</OnlineOnly>
	</div>
</form>
