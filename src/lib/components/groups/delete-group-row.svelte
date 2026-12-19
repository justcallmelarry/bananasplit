<script lang="ts">
	import { goto } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import { scheduleGroupDeletion } from '#lib/api/groups.js';
	import ConfirmDialog from '#lib/components/app/confirm-dialog.svelte';
	import OnlineOnly from '#lib/components/app/online-only.svelte';
	import DangerZoneRow from '#lib/components/app/danger-zone-row.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { config } from '#lib/config.svelte.js';
	import { formatPrefs } from '#lib/format-prefs.svelte.js';
	import { deletionDay, deletionErrorMessage, plannedDeletionDay } from '#lib/groups/deletion.js';
	import { m } from '#lib/i18n/index.svelte.js';
	import { repo } from '#lib/repo/index.js';

	let { groupId, groupName }: { groupId: string; groupName: string } = $props();

	let open = $state(false);

	const show = (day: string) => formatPrefs.longDate(day);
	const planned = $derived(show(plannedDeletionDay(config.current.groupDeletionGraceDays)));

	async function schedule() {
		let deleteAt: string;
		try {
			deleteAt = await scheduleGroupDeletion(groupId);
		} catch (err) {
			throw new Error(deletionErrorMessage(err, m('GroupDeletion.scheduleFailed')));
		}
		toast.success(
			m('GroupDeletion.scheduled', { name: groupName, date: show(deletionDay(deleteAt)) })
		);
		await goto('/groups');
		void repo.groups.refresh();
	}
</script>

<DangerZoneRow title={m('GroupDeletion.title')}>
	{#snippet children({ titleId })}
		<OnlineOnly reason={m('GroupDeletion.scheduleOffline')}>
			{#snippet children({ disabled })}
				<Button
					variant="destructive"
					{disabled}
					aria-describedby={titleId}
					onclick={() => (open = true)}
				>
					{m('GroupDeletion.button')}
				</Button>
			{/snippet}
		</OnlineOnly>
	{/snippet}
</DangerZoneRow>

<ConfirmDialog
	bind:open
	title={m('GroupDeletion.confirmTitle', { name: groupName })}
	description={m('GroupDeletion.confirmDescription', { date: planned })}
	confirmLabel={m('GroupDeletion.confirm')}
	onConfirm={schedule}
/>
