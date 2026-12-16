<script lang="ts">
	import { m } from '#lib/i18n/index.svelte.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { Switch } from '#lib/components/ui/switch/index.js';
	import {
		PUSH_CATEGORIES,
		pushEnabled,
		type PushCategory,
		type PushPrefsFields
	} from '#lib/groups/push-prefs.js';

	/** A switch per notification category (bananasplit#159), for the account and for a group. */
	let {
		id,
		settings,
		disabled = false,
		onchange
	}: {
		/** Prefix of the switches' ids, unique on the page. */
		id: string;
		settings: PushPrefsFields;
		disabled?: boolean;
		onchange: (category: PushCategory, enabled: boolean) => void;
	} = $props();
</script>

<div class="flex flex-col gap-4" data-testid={id}>
	{#each PUSH_CATEGORIES as category (category)}
		<div class="flex items-center gap-3">
			<Switch
				id={`${id}-${category}`}
				checked={pushEnabled(settings, category)}
				{disabled}
				onCheckedChange={(enabled) => onchange(category, enabled)}
			/>
			<Label for={`${id}-${category}`}>{m(`PushCategories.${category}`)}</Label>
		</div>
	{/each}
</div>
