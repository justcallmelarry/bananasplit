<script lang="ts">
	import { m } from '#lib/i18n/index.svelte.js';
	import { toast } from 'svelte-sonner';
	import OnlineOnly from '#lib/components/app/online-only.svelte';
	import SectionCard from '#lib/components/app/section-card.svelte';
	import { Label } from '#lib/components/ui/label/index.js';
	import { Switch } from '#lib/components/ui/switch/index.js';
	import { repo } from '#lib/repo/index.js';

	let { groupId, muted }: { groupId: string; muted: boolean } = $props();

	let saving = $state(false);

	async function change(notify: boolean) {
		saving = true;
		try {
			await repo.groups.savePrefs({ group: groupId, muted: !notify });
		} catch {
			toast.error(m('GroupMute.failed'));
		} finally {
			saving = false;
		}
	}
</script>

<SectionCard title={m('GroupMute.title')} description={m('GroupMute.description')}>
	<OnlineOnly reason={m('GroupMute.offline')} note>
		{#snippet children({ disabled })}
			<div class="flex items-center gap-3" data-testid="group-mute">
				<Switch
					id="group-notifications"
					checked={!muted}
					disabled={disabled || saving}
					onCheckedChange={change}
				/>
				<Label for="group-notifications">{m('GroupMute.label')}</Label>
			</div>
		{/snippet}
	</OnlineOnly>
</SectionCard>
