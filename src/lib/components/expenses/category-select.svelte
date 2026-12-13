<script lang="ts">
	import { m } from '#lib/i18n/index.svelte.js';
	import { ChevronsUpDown } from '@lucide/svelte';
	import { tick } from 'svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Command from '#lib/components/ui/command/index.js';
	import * as Popover from '#lib/components/ui/popover/index.js';
	import type { CategoryRow } from '#lib/db/types.js';
	import { normalizeString } from '#lib/format.js';
	import { categoryLabel, groupingLabel } from '#lib/groups/category-names.js';
	import { cn } from '#lib/utils.js';

	/**
	 * Picks a category, or none (`''`), from a list that can be searched by the category's name or
	 * the name of its group. The categories the group uses most come first, until a search starts.
	 */
	let {
		id,
		value = '',
		categories,
		frequent = [],
		onchange,
		invalid = false,
		describedBy,
		highlight = false,
		class: className
	}: {
		id: string;
		value?: string;
		categories: readonly CategoryRow[];
		frequent?: readonly CategoryRow[];
		onchange: (value: string) => void;
		invalid?: boolean;
		describedBy?: string;
		/** Marks a choice the form made for the user, so it is easy to see. */
		highlight?: boolean;
		class?: string;
	} = $props();

	const groups = $derived(
		Map.groupBy(
			[...categories].sort((a, b) => a.sort_order - b.sort_order),
			(category) => category.grouping
		)
	);
	let query = $state('');

	const needle = $derived(normalizeString(query.trim()));
	const shown = $derived(
		[...groups].flatMap(([grouping, items]) => {
			const group = groupingLabel(grouping);
			const hits = items.filter(
				(c) =>
					needle === '' ||
					normalizeString(categoryLabel(c.key, c.name)).includes(needle) ||
					normalizeString(group).includes(needle)
			);
			return hits.length > 0 ? [{ grouping, group, items: hits }] : [];
		})
	);
	const showNone = $derived(
		needle === '' || normalizeString(m('ExpenseForm.noCategory')).includes(needle)
	);
	const chosen = $derived(categories.find((c) => c.id === value));

	let open = $state(false);
	let trigger = $state<HTMLButtonElement | null>(null);

	async function choose(next: string) {
		onchange(next);
		open = false;
		await tick();
		trigger?.focus();
	}
</script>

<Popover.Root
	bind:open
	onOpenChange={(isOpen) => {
		if (!isOpen) query = '';
	}}
>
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
				class={cn(
					'w-full justify-between font-normal',
					highlight && 'border-ring bg-accent/60 ring-2 ring-ring/40',
					className
				)}
			>
				<span class="truncate">
					{chosen ? categoryLabel(chosen.key, chosen.name) : m('ExpenseForm.noCategory')}
				</span>
				<ChevronsUpDown class="opacity-50" />
			</Button>
		{/snippet}
	</Popover.Trigger>
	<Popover.Content class="w-(--bits-popover-anchor-width) min-w-64 p-0" align="start">
		<Command.Root shouldFilter={false}>
			<Command.Input bind:value={query} placeholder={m('CategorySelect.search')} />
			<Command.List class="max-h-72">
				{#if !showNone && shown.length === 0}
					<p class="py-6 text-center text-sm" role="status">{m('CategorySelect.empty')}</p>
				{/if}
				{#if showNone}
					<Command.Group>
						<Command.Item
							value={m('ExpenseForm.noCategory')}
							data-checked={value === ''}
							onSelect={() => choose('')}
						>
							{m('ExpenseForm.noCategory')}
						</Command.Item>
					</Command.Group>
				{/if}
				{#if frequent.length > 0 && query === ''}
					<Command.Group
						heading={m('ExpenseForm.categoryField.frequent')}
						data-testid="frequent-categories"
					>
						{#each frequent as category (category.id)}
							<Command.Item
								value={`frequent ${category.key}`}
								data-checked={value === category.id}
								onSelect={() => choose(category.id)}
							>
								{categoryLabel(category.key, category.name)}
							</Command.Item>
						{/each}
					</Command.Group>
				{/if}
				{#each shown as { grouping, group, items } (grouping)}
					<Command.Group heading={group}>
						{#each items as category (category.id)}
							<Command.Item
								value={category.key}
								data-checked={value === category.id}
								onSelect={() => choose(category.id)}
							>
								{categoryLabel(category.key, category.name)}
							</Command.Item>
						{/each}
					</Command.Group>
				{/each}
			</Command.List>
		</Command.Root>
	</Popover.Content>
</Popover.Root>
