<script lang="ts">
	import { m } from '#lib/i18n/index.svelte.js';
	import { toast } from 'svelte-sonner';
	import OnlineOnly from '#lib/components/app/online-only.svelte';
	import PushCategorySwitches from '#lib/components/app/push-category-switches.svelte';
	import SectionCard from '#lib/components/app/section-card.svelte';
	import { savePushDefaults } from '#lib/api/account.js';
	import { auth } from '#lib/auth.svelte.js';
	import { config } from '#lib/config.svelte.js';
	import { pushFields, pushPatch, type PushCategory } from '#lib/groups/push-prefs.js';

	/** What groups that follow the account's defaults notify about (bananasplit#159). */
	let saving = $state(false);

	async function change(category: PushCategory, enabled: boolean) {
		if (!auth.user) return;
		saving = true;
		try {
			await savePushDefaults(auth.user.id, pushPatch(category, enabled));
		} catch {
			toast.error(m('PushDefaults.failed'));
		} finally {
			saving = false;
		}
	}
</script>

{#if config.current.pushPublicKey && auth.user}
	<SectionCard title={m('PushDefaults.title')} description={m('PushDefaults.description')}>
		<OnlineOnly reason={m('PushDefaults.offline')} note>
			{#snippet children({ disabled })}
				<PushCategorySwitches
					id="push-defaults"
					settings={pushFields(auth.user)}
					disabled={disabled || saving}
					onchange={change}
				/>
			{/snippet}
		</OnlineOnly>
	</SectionCard>
{/if}
