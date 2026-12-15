<script lang="ts">
	import { m } from '#lib/i18n/index.svelte.js';
	import { untrack, type Snippet } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { setHiddenCategories } from '#lib/api/groups.js';
	import OnlineOnly from '#lib/components/app/online-only.svelte';
	import SectionCard from '#lib/components/app/section-card.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { Switch } from '#lib/components/ui/switch/index.js';
	import type { CategoryRow } from '#lib/db/types.js';
	import { categoryLabel, groupingLabel } from '#lib/groups/category-names.js';
	import { ALWAYS_SHOWN_KEY } from '#lib/groups/category-visibility.js';
	import { isNetworkError } from '#lib/pb-errors.js';

	/**
	 * Which categories the group offers in its expense form. Hiding only affects choosing: expenses
	 * keep theirs. The whole list is saved at once, so two people editing it last-write-win.
	 */
	let {
		groupId,
		categories,
		hidden,
		onSaved,
		children
	}: {
		groupId: string;
		categories: readonly CategoryRow[];
		hidden: readonly string[];
		onSaved: () => unknown;
		children?: Snippet;
	} = $props();

	let chosen = $state<string[]>(untrack(() => [...hidden]));
	let saving = $state(false);

	const known = $derived(new Set(categories.map((c) => c.id)));
	const sameAs = (a: readonly string[], b: readonly string[]) =>
		a.length === b.length && a.every((id) => b.includes(id));
	const saved = $derived(hidden.filter((id) => known.has(id)));
	const dirty = $derived(
		!sameAs(
			chosen.filter((id) => known.has(id)),
			saved
		)
	);

	$effect(() => {
		const latest = [...hidden];
		untrack(() => {
			if (!dirty) chosen = latest;
		});
	});

	const groups = $derived(
		Map.groupBy(
			[...categories].sort((a, b) => a.sort_order - b.sort_order),
			(category) => category.grouping
		)
	);
	const hiddenCount = $derived(chosen.filter((id) => known.has(id)).length);

	function setShown(id: string, shown: boolean) {
		chosen = shown ? chosen.filter((other) => other !== id) : [...chosen, id];
	}

	async function save() {
		saving = true;
		try {
			await setHiddenCategories(
				groupId,
				chosen.filter((id) => known.has(id))
			);
			await onSaved();
			toast.success(m('CategoriesSection.saved'));
		} catch (err) {
			toast.error(isNetworkError(err) ? m('SettingsPage.network') : m('CategoriesSection.failed'));
		} finally {
			saving = false;
		}
	}
</script>

<SectionCard title={m('CategoriesSection.title')} description={m('CategoriesSection.description')}>
	<details class="rounded-lg border" data-testid="categories-section">
		<summary class="cursor-pointer px-3 py-2.5 text-sm font-medium">
			{hiddenCount === 0
				? m('CategoriesSection.allShown')
				: m('CategoriesSection.someHidden', { count: hiddenCount })}
		</summary>
		<div class="flex flex-col gap-4 border-t p-3">
			{#each groups as [grouping, items] (grouping)}
				<fieldset class="flex flex-col gap-2">
					<legend class="mb-1 text-sm font-semibold text-muted-foreground">
						{groupingLabel(grouping)}
					</legend>
					{#each items as category (category.id)}
						{@const always = category.key === ALWAYS_SHOWN_KEY}
						<div class="flex items-center gap-3">
							<Switch
								id={`category-${category.id}`}
								checked={always || !chosen.includes(category.id)}
								disabled={always || saving}
								onCheckedChange={(shown) => setShown(category.id, shown)}
							/>
							<Label for={`category-${category.id}`} class="font-normal">
								{categoryLabel(category.key, category.name)}
								{#if always}
									<span class="text-muted-foreground">· {m('CategoriesSection.alwaysShown')}</span>
								{/if}
							</Label>
						</div>
					{/each}
				</fieldset>
			{/each}
		</div>
	</details>
	<div class="mt-3 flex flex-wrap items-center gap-2">
		<OnlineOnly reason={m('CategoriesSection.offline')} note>
			{#snippet children({ disabled })}
				<Button
					onclick={save}
					disabled={disabled || saving || !dirty}
					data-testid="categories-save"
				>
					{m('CategoriesSection.save')}
				</Button>
				<Button
					variant="outline"
					onclick={() => (chosen = [])}
					disabled={saving || chosen.length === 0}
					data-testid="categories-show-all"
				>
					{m('CategoriesSection.showAll')}
				</Button>
			{/snippet}
		</OnlineOnly>
	</div>
	{@render children?.()}
</SectionCard>
