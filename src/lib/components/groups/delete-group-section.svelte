<script lang="ts">
	import { goto } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import { scheduleGroupDeletion } from '#lib/api/groups.js';
	import ConfirmDialog from '#lib/components/app/confirm-dialog.svelte';
	import OnlineOnly from '#lib/components/app/online-only.svelte';
	import SectionCard from '#lib/components/app/section-card.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { config } from '#lib/config.svelte.js';
	import { formatDateOnly } from '#lib/format.js';
	import { formatPrefs } from '#lib/format-prefs.svelte.js';
	import { deletionDay, deletionErrorMessage, plannedDeletionDay } from '#lib/groups/deletion.js';
	import { m } from '#lib/i18n/index.svelte.js';
	import { repo } from '#lib/repo/index.js';

	let { groupId, groupName }: { groupId: string; groupName: string } = $props();

	let open = $state(false);

	const show = (day: string) =>
		formatDateOnly(day, formatPrefs.formatLocale ?? 'en', { dateStyle: 'medium' });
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

<SectionCard
	title={m('GroupDeletion.title')}
	description={m('GroupDeletion.description', { date: planned })}
	class="border-destructive/40"
>
	<OnlineOnly reason={m('GroupDeletion.scheduleOffline')} note>
		{#snippet children({ disabled })}
			<Button variant="destructive" {disabled} onclick={() => (open = true)}>
				{m('GroupDeletion.button')}
			</Button>
		{/snippet}
	</OnlineOnly>
</SectionCard>

<ConfirmDialog
	bind:open
	title={m('GroupDeletion.confirmTitle', { name: groupName })}
	description={m('GroupDeletion.confirmDescription', { date: planned })}
	confirmLabel={m('GroupDeletion.confirm')}
	onConfirm={schedule}
/>
