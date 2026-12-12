<script lang="ts">
	import { i18n, m } from '#lib/i18n/index.svelte.js';
	import { ChevronsUpDown } from '@lucide/svelte';
	import { tick } from 'svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Command from '#lib/components/ui/command/index.js';
	import * as Popover from '#lib/components/ui/popover/index.js';
	import { defaultCurrencyList, type Currency } from '#lib/currency.js';
	import { cn } from '#lib/utils.js';

	/**
	 * Picks one of the supported currencies, or "Custom" (code ''), where the group sets its own
	 * symbol. `onchange` gets the chosen currency so the form can take over its symbol. Without
	 * `allowCustom` there is no custom entry and nothing is chosen until the user picks; `exclude`
	 * leaves one code out of the list.
	 */
	let {
		id,
		code = $bindable(''),
		allowCustom = true,
		exclude = '',
		onchange,
		invalid = false,
		describedBy,
		class: className
	}: {
		id: string;
		code?: string;
		allowCustom?: boolean;
		exclude?: string;
		onchange?: (currency: Currency) => void;
		invalid?: boolean;
		describedBy?: string;
		class?: string;
	} = $props();

	const currencies = $derived(
		defaultCurrencyList(
			i18n.locale,
			allowCustom ? m('GroupForm.CurrencyCodeField.customOption') : null
		).filter((c) => c.code === '' || c.code !== exclude)
	);
	const selected = $derived(
		currencies.find((c) => c.code === code) ?? (allowCustom ? currencies[0] : undefined)
	);

	let open = $state(false);
	let trigger = $state<HTMLButtonElement | null>(null);

	async function choose(currency: Currency) {
		code = currency.code;
		onchange?.(currency);
		open = false;
		await tick();
		trigger?.focus();
	}
</script>

<Popover.Root bind:open>
	<Popover.Trigger bind:ref={trigger}>
		{#snippet child({ props })}
			<Button
				{...props}
				{id}
				variant="outline"
				role="combobox"
				aria-expanded={open}
				aria-invalid={invalid}
				aria-describedby={describedBy}
				class={cn('w-full justify-between font-normal', className)}
			>
				<span class="truncate">
					{#if !selected}
						<span class="text-muted-foreground">{m('CurrencySelect.choose')}</span>
					{:else if selected.code}
						<span class="font-medium">{selected.code}</span>
						<span class="text-muted-foreground">· {selected.name} ({selected.symbol})</span>
					{:else}
						<span class="font-medium">{m('GroupForm.CurrencyCodeField.customOption')}</span>
						<span class="text-muted-foreground">· {m('CurrencySelect.customHint')}</span>
					{/if}
				</span>
				<ChevronsUpDown class="opacity-50" />
			</Button>
		{/snippet}
	</Popover.Trigger>
	<Popover.Content class="w-(--bits-popover-anchor-width) min-w-72 p-0" align="start">
		<Command.Root>
			<Command.Input placeholder={m('CurrencySelect.search')} />
			<Command.List class="max-h-72">
				<Command.Empty>{m('CurrencySelect.empty')}</Command.Empty>
				<Command.Group>
					{#each currencies as currency (currency.code)}
						<Command.Item
							value={currency.code || 'custom'}
							keywords={[currency.name, currency.symbol, currency.code]}
							data-checked={currency.code === code}
							onSelect={() => choose(currency)}
						>
							{#if currency.code}
								<span class="w-10 font-medium">{currency.code}</span>
								<span class="truncate">{currency.name}</span>
								<span class="text-muted-foreground">{currency.symbol}</span>
							{:else}
								<span class="font-medium">{m('GroupForm.CurrencyCodeField.customOption')}</span>
								<span class="text-muted-foreground">{m('CurrencySelect.customHint')}</span>
							{/if}
						</Command.Item>
					{/each}
				</Command.Group>
			</Command.List>
		</Command.Root>
	</Popover.Content>
</Popover.Root>
