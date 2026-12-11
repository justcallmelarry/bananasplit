<script lang="ts">
	import { CloudOff } from '@lucide/svelte';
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
	import type { MoneyDisplay } from '#lib/money.js';

	/**
	 * The regional format and currency display with a live preview. Used on the account page and in
	 * the user menu; changes apply to the whole app at once.
	 */
	let { idPrefix = 'format' }: { idPrefix?: string } = $props();

	const t = {
		locale: 'Regional format',
		localeHelp: 'How numbers, currency and dates are written. It is separate from the language.',
		auto: (name: string) => `Auto (${name})`,
		autoUnknown: 'Auto',
		display: 'Currency display',
		displayLabel: 'How to show currencies',
		symbol: 'Symbol',
		symbolHint: 'The local symbol where the currency is home, the code elsewhere.',
		code: 'Code',
		codeHint: 'Always the ISO code, such as EUR. Clearer in groups with several currencies.',
		preview: 'Preview',
		unsynced: 'Saved on this device. It reaches your account when you are online.'
	};

	const AUTO = '__auto__';

	const choice = $derived(formatPrefs.choice);
	const options = $derived(
		(FORMAT_LOCALES as readonly string[]).includes(choice.formatLocale) || !choice.formatLocale
			? [...FORMAT_LOCALES]
			: [choice.formatLocale, ...FORMAT_LOCALES]
	);
	const preview = $derived(formatPreview(choice, formatPrefs.auto));
	const triggerText = $derived(
		choice.formatLocale
			? formatLocaleLabel(choice.formatLocale)
			: formatPrefs.auto
				? t.auto(formatLocaleLabel(formatPrefs.auto))
				: t.autoUnknown
	);

	const update = (change: Partial<FormatChoice>) => formatPrefs.set({ ...choice, ...change });
</script>

<div class="flex flex-col gap-5">
	<div class="flex flex-col gap-1.5">
		<Label for={`${idPrefix}-locale`}>{t.locale}</Label>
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
					label={formatPrefs.auto ? t.auto(formatLocaleLabel(formatPrefs.auto)) : t.autoUnknown}
				/>
				{#each options as tag (tag)}
					<Select.Item value={tag} label={`${formatLocaleLabel(tag)} · ${tag}`} />
				{/each}
			</Select.Content>
		</Select.Root>
		<p class="text-sm text-muted-foreground">{t.localeHelp}</p>
	</div>

	<fieldset class="flex flex-col gap-2">
		<legend class="mb-1 text-sm font-medium">{t.display}</legend>
		<RadioGroup.Root
			value={choice.display}
			onValueChange={(value) => update({ display: value as MoneyDisplay })}
			aria-label={t.displayLabel}
			class="gap-3"
		>
			{#each [{ value: 'symbol', label: t.symbol, hint: t.symbolHint }, { value: 'code', label: t.code, hint: t.codeHint }] as option (option.value)}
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
		<p class="text-sm text-muted-foreground">{t.preview}</p>
		<p class="text-lg font-semibold tabular-nums" data-testid="format-preview-money">
			{preview.money}
		</p>
		<p class="tabular-nums" data-testid="format-preview-date">{preview.date}</p>
	</div>

	{#if formatPrefs.unsynced}
		<p class="flex items-center gap-2 text-sm text-muted-foreground" data-testid="format-unsynced">
			<CloudOff class="size-4" aria-hidden="true" />
			{t.unsynced}
		</p>
	{/if}
</div>
