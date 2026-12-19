<script lang="ts">
	import { toast } from 'svelte-sonner';
	import { archiveGroup } from '#lib/api/groups.js';
	import ConfirmDialog from '#lib/components/app/confirm-dialog.svelte';
	import OnlineOnly from '#lib/components/app/online-only.svelte';
	import DangerZoneRow from '#lib/components/app/danger-zone-row.svelte';
	import UnarchiveGroupButton from '#lib/components/groups/unarchive-group-button.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { archiveErrorMessage } from '#lib/groups/archive.js';
	import { m } from '#lib/i18n/index.svelte.js';

	let {
		groupId,
		groupName,
		archived,
		unsettled,
		onDone
	}: {
		groupId: string;
		groupName: string;
		archived: boolean;
		unsettled: boolean;
		onDone: () => unknown;
	} = $props();

	let open = $state(false);

	async function archive() {
		try {
			await archiveGroup(groupId);
		} catch (err) {
			throw new Error(archiveErrorMessage(err, m('GroupArchive.archiveFailed')));
		}
		toast.success(m('GroupArchive.archived', { name: groupName }));
		await onDone();
	}
</script>

<DangerZoneRow title={archived ? m('GroupArchive.archivedTitle') : m('GroupArchive.title')}>
	{#snippet children({ titleId })}
		{#if archived}
			<UnarchiveGroupButton {groupId} {groupName} {onDone} size="default" describedBy={titleId} />
		{:else}
			<OnlineOnly reason={m('GroupArchive.archiveOffline')}>
				{#snippet children({ disabled })}
					<Button
						variant="outline"
						{disabled}
						aria-describedby={titleId}
						onclick={() => (open = true)}
					>
						{m('GroupArchive.button')}
					</Button>
				{/snippet}
			</OnlineOnly>
		{/if}
	{/snippet}
</DangerZoneRow>

<ConfirmDialog
	bind:open
	title={m('GroupArchive.confirmTitle', { name: groupName })}
	description={unsettled
		? m('GroupArchive.confirmUnsettled')
		: m('GroupArchive.confirmDescription')}
	confirmLabel={m('GroupArchive.confirm')}
	onConfirm={archive}
/>
