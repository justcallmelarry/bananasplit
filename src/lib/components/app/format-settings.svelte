<script lang="ts">
	import { i18n, m } from '#lib/i18n/index.svelte.js';
	import { CloudOff } from '@lucide/svelte';
	import { DATE_LONGS, DATE_SHORTS, formatLongDate, formatShortDate } from '#lib/format.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import * as RadioGroup from '#lib/components/ui/radio-group/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import {
		FORMAT_LOCALES,
		formatLocaleLabel,
		formatPreview,
		type FormatChoice
	} from '#lib/format-prefs.js';
	import { formatPrefs } from '#lib/format-prefs.svelte.js';
	import type { DateLong, DateShort } from '#lib/format.js';
	import type { MoneyDisplay } from '#lib/money.js';

	/**
	 * The regional format and currency display with a live preview. Used on the account page and in
	 * the user menu; changes apply to the whole app at once.
	 */
	let { idPrefix = 'format' }: { idPrefix?: string } = $props();

	const AUTO = '__auto__';
	const REGIONAL = '__regional__';
	const selectValue = (value: string) => value || REGIONAL;
	const fromSelect = (value: string) => (value === REGIONAL ? '' : value);

	const choice = $derived(formatPrefs.choice);
	const options = $derived(
		(FORMAT_LOCALES as readonly string[]).includes(choice.formatLocale) || !choice.formatLocale
			? [...FORMAT_LOCALES]
			: [choice.formatLocale, ...FORMAT_LOCALES]
	);
	const preview = $derived(formatPreview(choice, formatPrefs.auto));
	const triggerText = $derived(
		choice.formatLocale
			? formatLocaleLabel(choice.formatLocale, i18n.locale)
			: formatPrefs.auto
				? m('FormatSettings.auto', { name: formatLocaleLabel(formatPrefs.auto, i18n.locale) })
				: m('FormatSettings.autoUnknown')
	);

	const SAMPLE = '2026-12-13';
	const dateFormat = $derived({
		formatLocale: choice.formatLocale || formatPrefs.auto,
		dateShort: choice.dateShort,
		dateLong: choice.dateLong
	});
	const shortOptions = $derived(
		DATE_SHORTS.map((value) => ({
			value,
			label: formatShortDate(SAMPLE, { ...dateFormat, dateShort: value })
		}))
	);
	const longOptions = $derived(
		DATE_LONGS.map((value) => ({
			value,
			label: formatLongDate(SAMPLE, { ...dateFormat, dateLong: value })
		}))
	);
	const optionLabel = (value: string, label: string) =>
		value === '' ? m('FormatSettings.dateRegional', { example: label }) : label;

	const update = (change: Partial<FormatChoice>) => formatPrefs.set({ ...choice, ...change });
</script>

<div class="flex flex-col gap-5">
	<div class="flex flex-col gap-1.5">
		<Label for={`${idPrefix}-locale`}>{m('FormatSettings.locale')}</Label>
		<Select.Root
			type="single"
			value={choice.formatLocale || AUTO}
			onValueChange={(value) => update({ formatLocale: value === AUTO ? '' : value })}
		>
			<Select.Trigger id={`${idPrefix}-locale`} class="w-full sm:w-80" data-testid="format-locale">
				{triggerText}
			</Select.Trigger>
			<Select.Content class="max-h-80">
				<Select.Item
					value={AUTO}
					label={formatPrefs.auto
						? m('FormatSettings.auto', { name: formatLocaleLabel(formatPrefs.auto, i18n.locale) })
						: m('FormatSettings.autoUnknown')}
				/>
				{#each options as tag (tag)}
					<Select.Item value={tag} label={`${formatLocaleLabel(tag, i18n.locale)} · ${tag}`} />
				{/each}
			</Select.Content>
		</Select.Root>
		<p class="text-sm text-muted-foreground">{m('FormatSettings.localeHelp')}</p>
	</div>

	<div class="grid gap-5 sm:grid-cols-2">
		<div class="flex flex-col gap-1.5">
			<Label for={`${idPrefix}-date-short`}>{m('FormatSettings.dateShort')}</Label>
			<Select.Root
				type="single"
				value={selectValue(choice.dateShort)}
				onValueChange={(value) => update({ dateShort: fromSelect(value) as DateShort })}
			>
				<Select.Trigger id={`${idPrefix}-date-short`} class="w-full" data-testid="date-short">
					{optionLabel(
						choice.dateShort,
						shortOptions.find((o) => o.value === choice.dateShort)?.label ?? ''
					)}
				</Select.Trigger>
				<Select.Content>
					{#each shortOptions as option (option.value)}
						<Select.Item
							value={selectValue(option.value)}
							label={optionLabel(option.value, option.label)}
							data-testid={`date-short-${option.value || 'regional'}`}
						/>
					{/each}
				</Select.Content>
			</Select.Root>
			<p class="text-sm text-muted-foreground">{m('FormatSettings.dateShortHelp')}</p>
		</div>
		<div class="flex flex-col gap-1.5">
			<Label for={`${idPrefix}-date-long`}>{m('FormatSettings.dateLong')}</Label>
			<Select.Root
				type="single"
				value={selectValue(choice.dateLong)}
				onValueChange={(value) => update({ dateLong: fromSelect(value) as DateLong })}
			>
				<Select.Trigger id={`${idPrefix}-date-long`} class="w-full" data-testid="date-long">
					{optionLabel(
						choice.dateLong,
						longOptions.find((o) => o.value === choice.dateLong)?.label ?? ''
					)}
				</Select.Trigger>
				<Select.Content>
					{#each longOptions as option (option.value)}
						<Select.Item
							value={selectValue(option.value)}
							label={optionLabel(option.value, option.label)}
							data-testid={`date-long-${option.value || 'regional'}`}
						/>
					{/each}
				</Select.Content>
			</Select.Root>
			<p class="text-sm text-muted-foreground">{m('FormatSettings.dateLongHelp')}</p>
		</div>
	</div>

	<fieldset class="flex flex-col gap-2">
		<legend class="mb-1 text-sm font-medium">{m('FormatSettings.display')}</legend>
		<RadioGroup.Root
			value={choice.display}
			onValueChange={(value) => update({ display: value as MoneyDisplay })}
			aria-label={m('FormatSettings.displayLabel')}
			class="gap-3"
		>
			{#each [{ value: 'symbol', label: m('FormatSettings.symbol'), hint: m('FormatSettings.symbolHint') }, { value: 'code', label: m('FormatSettings.code'), hint: m('FormatSettings.codeHint') }] as option (option.value)}
				<div class="flex items-start gap-3">
					<RadioGroup.Item
						value={option.value}
						id={`${idPrefix}-display-${option.value}`}
						class="mt-0.5"
					/>
					<Label for={`${idPrefix}-display-${option.value}`} class="flex-col items-start gap-0.5">
						<span>{option.label}</span>
						<span class="text-sm font-normal text-muted-foreground">{option.hint}</span>
					</Label>
				</div>
			{/each}
		</RadioGroup.Root>
	</fieldset>

	<div class="rounded-lg border bg-muted/40 px-4 py-3" data-testid="format-preview">
		<p class="text-sm text-muted-foreground">{m('FormatSettings.preview')}</p>
		<p class="text-lg font-semibold tabular-nums" data-testid="format-preview-money">
			{preview.money}
		</p>
		<p class="tabular-nums" data-testid="format-preview-date">
			{m('FormatSettings.previewShort')}: {preview.shortDate}
		</p>
		<p class="tabular-nums" data-testid="format-preview-long-date">
			{m('FormatSettings.previewLong')}: {preview.longDate}
		</p>
	</div>

	{#if formatPrefs.unsynced}
		<p class="flex items-center gap-2 text-sm text-muted-foreground" data-testid="format-unsynced">
			<CloudOff class="size-4" aria-hidden="true" />
			{m('FormatSettings.unsynced')}
		</p>
	{/if}
</div>
