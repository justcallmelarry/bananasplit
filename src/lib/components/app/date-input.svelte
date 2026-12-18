<script lang="ts">
	import { CalendarDate, type DateValue } from '@internationalized/date';
	import { CalendarDays, X } from '@lucide/svelte';
	import { untrack } from 'svelte';
	import { m } from '#lib/i18n/index.svelte.js';
	import { Calendar } from '#lib/components/ui/calendar/index.js';
	import * as InputGroup from '#lib/components/ui/input-group/index.js';
	import * as Popover from '#lib/components/ui/popover/index.js';
	import { formatShortDate, parseShortDate, todayDateOnly } from '#lib/format.js';
	import { formatPrefs } from '#lib/format-prefs.svelte.js';

	/**
	 * A date field written in the user's short date format, with a calendar to pick from. `value`
	 * is `YYYY-MM-DD`, or whatever was typed when it is not a real date, so the form's validation
	 * can name the problem. A year first is always read as year-month-day. An `emptyText` makes it
	 * optional: it stands in the empty field instead of an example date, and a button clears it.
	 */
	let {
		id,
		value = $bindable(''),
		min,
		max,
		invalid = false,
		describedBy,
		disabled = false,
		emptyText,
		onchange
	}: {
		id: string;
		value?: string;
		min?: string;
		max?: string;
		invalid?: boolean;
		describedBy?: string;
		disabled?: boolean;
		emptyText?: string;
		onchange?: (value: string) => void;
	} = $props();

	const format = $derived(formatPrefs.dateFormat);
	const placeholder = $derived(emptyText ?? formatShortDate(todayDateOnly(), format));

	let text = $state('');
	let open = $state(false);

	$effect(() => {
		const current = untrack(() => text);
		const iso = parseShortDate(value, format);
		if (iso) {
			if (iso !== parseShortDate(current, format)) text = formatShortDate(iso, format);
		} else if (value !== current.trim()) {
			text = value;
		}
	});

	function commit(next: string) {
		value = next;
		onchange?.(next);
	}

	function toDateValue(iso: string | undefined): DateValue | undefined {
		const parsed = iso ? parseShortDate(iso, format) : null;
		if (!parsed) return undefined;
		const [y, mo, d] = parsed.split('-').map(Number);
		return new CalendarDate(y, mo, d);
	}

	const selected = $derived(toDateValue(value));
</script>

<InputGroup.Root>
	<InputGroup.Input
		{id}
		bind:value={text}
		inputmode="numeric"
		autocomplete="off"
		{disabled}
		{placeholder}
		aria-invalid={invalid}
		aria-describedby={describedBy}
		oninput={() => commit(parseShortDate(text, format) ?? text.trim())}
		onblur={() => {
			const parsed = parseShortDate(text, format);
			if (parsed) text = formatShortDate(parsed, format);
		}}
	/>
	<InputGroup.Addon align="inline-end">
		{#if emptyText !== undefined && text !== ''}
			<InputGroup.Button
				{disabled}
				size="icon-xs"
				aria-label={m('DateInput.clear')}
				data-testid="date-input-clear"
				onclick={() => {
					text = '';
					commit('');
				}}
			>
				<X />
			</InputGroup.Button>
		{/if}
		<Popover.Root bind:open>
			<Popover.Trigger>
				{#snippet child({ props })}
					<InputGroup.Button
						{...props}
						{disabled}
						size="icon-xs"
						aria-label={m('DateInput.openCalendar')}
					>
						<CalendarDays />
					</InputGroup.Button>
				{/snippet}
			</Popover.Trigger>
			<Popover.Content class="w-auto p-0" align="end">
				<Calendar
					type="single"
					value={selected}
					minValue={toDateValue(min)}
					maxValue={toDateValue(max)}
					locale={formatPrefs.formatLocale ?? 'en'}
					onValueChange={(next) => {
						if (!next) return;
						const iso = `${next.year}-${String(next.month).padStart(2, '0')}-${String(next.day).padStart(2, '0')}`;
						commit(iso);
						open = false;
					}}
				/>
			</Popover.Content>
		</Popover.Root>
	</InputGroup.Addon>
</InputGroup.Root>
