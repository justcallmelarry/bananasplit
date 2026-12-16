<script lang="ts">
	import { m } from '#lib/i18n/index.svelte.js';
	import { toast } from 'svelte-sonner';
	import OnlineOnly from '#lib/components/app/online-only.svelte';
	import PushCategorySwitches from '#lib/components/app/push-category-switches.svelte';
	import SectionCard from '#lib/components/app/section-card.svelte';
	import { Label } from '#lib/components/ui/label/index.js';
	import { Switch } from '#lib/components/ui/switch/index.js';
	import { auth } from '#lib/auth.svelte.js';
	import type { PrefsRow } from '#lib/db/types.js';
	import { pushFields, pushPatch, type PushCategory } from '#lib/groups/push-prefs.js';
	import type { PrefsInput } from '#lib/repo/remote.js';
	import { repo } from '#lib/repo/index.js';

	/**
	 * What this member is notified about in the group (bananasplit#159): the account's defaults, or
	 * a set of its own that starts as a copy of them.
	 */
	let { groupId, prefs }: { groupId: string; prefs: PrefsRow | null } = $props();

	let saving = $state(false);
	const custom = $derived(prefs?.push_custom === true);

	async function save(patch: Omit<PrefsInput, 'group'>) {
		saving = true;
		try {
			await repo.groups.savePrefs({ group: groupId, ...patch });
		} catch {
			toast.error(m('GroupNotifications.failed'));
		} finally {
			saving = false;
		}
	}

	const useDefaults = (follow: boolean) =>
		save(follow ? { push_custom: false } : { push_custom: true, ...pushFields(auth.user) });
	const change = (category: PushCategory, enabled: boolean) => save(pushPatch(category, enabled));
</script>

<SectionCard
	title={m('GroupNotifications.title')}
	description={m('GroupNotifications.description')}
>
	<OnlineOnly reason={m('GroupNotifications.offline')} note>
		{#snippet children({ disabled })}
			<div class="flex flex-col gap-4" data-testid="group-notifications">
				<div class="flex items-start gap-3">
					<Switch
						id="group-notifications-defaults"
						class="mt-0.5"
						checked={!custom}
						disabled={disabled || saving}
						onCheckedChange={useDefaults}
					/>
					<div class="flex flex-col gap-1">
						<Label for="group-notifications-defaults">{m('GroupNotifications.useDefaults')}</Label>
						<p class="text-sm text-muted-foreground">{m('GroupNotifications.useDefaultsHint')}</p>
						<a class="text-sm text-link underline underline-offset-4" href="/account">
							{m('GroupNotifications.account')}
						</a>
					</div>
				</div>
				{#if custom && prefs}
					<div class="border-t pt-4">
						<PushCategorySwitches
							id="group-push"
							settings={pushFields(prefs)}
							disabled={disabled || saving}
							onchange={change}
						/>
					</div>
				{/if}
			</div>
		{/snippet}
	</OnlineOnly>
</SectionCard>
