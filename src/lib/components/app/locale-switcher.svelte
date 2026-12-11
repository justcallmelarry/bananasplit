<script lang="ts">
	import { Languages } from '@lucide/svelte';
	import * as Select from '#lib/components/ui/select/index.js';
	import { i18n, m, setLocale } from '#lib/i18n/index.svelte.js';
	import { LOCALES, localeInfo } from '#lib/i18n/locales.js';

	/** `compact` is for the headers: an icon and the language code. */
	let { id, compact = false }: { id?: string; compact?: boolean } = $props();
</script>

<Select.Root type="single" value={i18n.locale} onValueChange={(code) => void setLocale(code)}>
	<Select.Trigger
		{id}
		size={compact ? 'sm' : 'default'}
		aria-label={m('LocaleSwitcher.label')}
		class={compact ? 'border-transparent shadow-none' : 'w-full sm:w-80'}
		data-testid="locale-switcher"
	>
		{#if compact}
			<Languages aria-hidden="true" />
			<span class="text-xs uppercase">{i18n.locale.split('-')[0]}</span>
		{:else}
			<span lang={i18n.locale}>{localeInfo(i18n.locale).name}</span>
		{/if}
	</Select.Trigger>
	<Select.Content class="max-h-80">
		{#each LOCALES as locale (locale.code)}
			<Select.Item value={locale.code} label={locale.name} lang={locale.code} dir={locale.dir} />
		{/each}
	</Select.Content>
</Select.Root>
