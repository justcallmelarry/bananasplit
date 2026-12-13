<script lang="ts">
	import { m } from '#lib/i18n/index.svelte.js';
	import { onMount } from 'svelte';
	import { toast } from 'svelte-sonner';
	import OnlineOnly from '#lib/components/app/online-only.svelte';
	import SectionCard from '#lib/components/app/section-card.svelte';
	import { Label } from '#lib/components/ui/label/index.js';
	import { Switch } from '#lib/components/ui/switch/index.js';
	import { config } from '#lib/config.svelte.js';
	import { pwa } from '#lib/pwa/pwa.svelte.js';
	import { disablePush, enablePush, pushEnabledHere, pushSupported } from '#lib/push/client.js';

	let supported = $state(true);
	let enabled = $state(false);
	let ready = $state(false);
	let busy = $state(false);
	let denied = $state(false);

	onMount(async () => {
		supported = pushSupported();
		if (supported) {
			try {
				enabled = await pushEnabledHere();
			} catch {
				enabled = false;
			}
			denied = Notification.permission === 'denied';
		}
		ready = true;
	});

	async function change(checked: boolean) {
		busy = true;
		try {
			if (checked) {
				const outcome = await enablePush(config.current.pushPublicKey);
				denied = outcome === 'denied';
				supported = outcome !== 'unsupported';
				enabled = outcome === 'enabled';
			} else {
				await disablePush();
				enabled = false;
			}
		} catch {
			enabled = await pushEnabledHere().catch(() => false);
			toast.error(m('PushSettings.failed'));
		} finally {
			busy = false;
		}
	}
</script>

{#if config.current.pushPublicKey}
	<SectionCard title={m('PushSettings.title')} description={m('PushSettings.description')}>
		<div data-testid="push-settings">
			{#if !supported}
				<p class="text-sm text-muted-foreground">
					{pwa.ios && !pwa.standalone
						? m('PushSettings.unsupportedIos')
						: m('PushSettings.unsupported')}
				</p>
			{:else}
				<OnlineOnly reason={m('PushSettings.offline')} note>
					{#snippet children({ disabled })}
						<div class="flex items-center gap-3">
							<Switch
								id="push-notifications"
								checked={enabled}
								disabled={disabled || busy || !ready}
								onCheckedChange={change}
							/>
							<Label for="push-notifications">{m('PushSettings.label')}</Label>
						</div>
					{/snippet}
				</OnlineOnly>
				{#if denied}
					<p class="mt-3 text-sm text-muted-foreground" role="status">{m('PushSettings.denied')}</p>
				{/if}
			{/if}
		</div>
	</SectionCard>
{/if}
