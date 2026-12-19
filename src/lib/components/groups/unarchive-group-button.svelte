<script lang="ts">
	import { toast } from 'svelte-sonner';
	import { unarchiveGroup } from '#lib/api/groups.js';
	import OnlineOnly from '#lib/components/app/online-only.svelte';
	import { Button, type ButtonSize } from '#lib/components/ui/button/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import { archiveErrorMessage } from '#lib/groups/archive.js';
	import { m } from '#lib/i18n/index.svelte.js';

	let {
		groupId,
		groupName,
		onDone,
		size = 'sm',
		describedBy
	}: {
		groupId: string;
		groupName: string;
		onDone: () => unknown;
		size?: ButtonSize;
		describedBy?: string;
	} = $props();

	let busy = $state(false);

	async function unarchive() {
		busy = true;
		try {
			await unarchiveGroup(groupId);
		} catch (err) {
			toast.error(archiveErrorMessage(err, m('GroupArchive.unarchiveFailed')));
			busy = false;
			return;
		}
		toast.success(m('GroupArchive.unarchived', { name: groupName }));
		await onDone();
		busy = false;
	}
</script>

<OnlineOnly reason={m('GroupArchive.unarchiveOffline')}>
	{#snippet children({ disabled })}
		<Button
			variant="outline"
			{size}
			disabled={disabled || busy}
			aria-describedby={describedBy}
			onclick={unarchive}
		>
			{#if busy}<Spinner />{/if}
			{m('GroupArchive.unarchive')}
		</Button>
	{/snippet}
</OnlineOnly>
