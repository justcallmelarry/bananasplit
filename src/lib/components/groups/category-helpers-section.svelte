<script lang="ts">
	import { m } from '#lib/i18n/index.svelte.js';
	import { toast } from 'svelte-sonner';
	import OnlineOnly from '#lib/components/app/online-only.svelte';
	import SectionCard from '#lib/components/app/section-card.svelte';
	import { Label } from '#lib/components/ui/label/index.js';
	import { Switch } from '#lib/components/ui/switch/index.js';
	import { repo } from '#lib/repo/index.js';

	let {
		groupId,
		suggestionsOff,
		frequentOff
	}: { groupId: string; suggestionsOff: boolean; frequentOff: boolean } = $props();

	let saving = $state(false);

	async function save(patch: {
		category_suggestions_off?: boolean;
		frequent_categories_off?: boolean;
	}) {
		saving = true;
		try {
			await repo.groups.savePrefs({ group: groupId, ...patch });
		} catch {
			toast.error(m('CategoryHelpers.failed'));
		} finally {
			saving = false;
		}
	}
</script>

<SectionCard title={m('CategoryHelpers.title')} description={m('CategoryHelpers.description')}>
	<OnlineOnly reason={m('CategoryHelpers.offline')} note>
		{#snippet children({ disabled })}
			<div class="flex flex-col gap-4" data-testid="category-helpers">
				<div class="flex items-start gap-3">
					<Switch
						id="category-suggestions"
						class="mt-0.5"
						checked={!suggestionsOff}
						disabled={disabled || saving}
						onCheckedChange={(on) => save({ category_suggestions_off: !on })}
					/>
					<div class="flex flex-col gap-1">
						<Label for="category-suggestions">{m('CategoryHelpers.suggestions')}</Label>
						<p class="text-sm text-muted-foreground">{m('CategoryHelpers.suggestionsHint')}</p>
					</div>
				</div>
				<div class="flex items-start gap-3">
					<Switch
						id="frequent-categories"
						class="mt-0.5"
						checked={!frequentOff}
						disabled={disabled || saving}
						onCheckedChange={(on) => save({ frequent_categories_off: !on })}
					/>
					<div class="flex flex-col gap-1">
						<Label for="frequent-categories">{m('CategoryHelpers.frequent')}</Label>
						<p class="text-sm text-muted-foreground">{m('CategoryHelpers.frequentHint')}</p>
					</div>
				</div>
			</div>
		{/snippet}
	</OnlineOnly>
</SectionCard>
