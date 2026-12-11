<script lang="ts">
	import { toast } from 'svelte-sonner';
	import { restoreGroup } from '#lib/api/groups.js';
	import OnlineOnly from '#lib/components/app/online-only.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import { deletionErrorMessage } from '#lib/groups/deletion.js';
	import { m } from '#lib/i18n/index.svelte.js';

	let {
		groupId,
		groupName,
		onRestored
	}: { groupId: string; groupName: string; onRestored: () => unknown } = $props();

	let busy = $state(false);

	async function restore() {
		busy = true;
		try {
			await restoreGroup(groupId);
		} catch (err) {
			toast.error(deletionErrorMessage(err, m('GroupDeletion.restoreFailed')));
			busy = false;
			return;
		}
		toast.success(m('GroupDeletion.restored', { name: groupName }));
		await onRestored();
		busy = false;
	}
</script>

<OnlineOnly reason={m('GroupDeletion.restoreOffline')}>
	{#snippet children({ disabled })}
		<Button variant="outline" size="sm" disabled={disabled || busy} onclick={restore}>
			{#if busy}<Spinner />{/if}
			{m('GroupDeletion.restore')}
		</Button>
	{/snippet}
</OnlineOnly>
