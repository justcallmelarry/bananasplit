<script lang="ts">
	import { m } from '#lib/i18n/index.svelte.js';
	import { goto } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import { deleteAccount } from '#lib/api/account.js';
	import { auth } from '#lib/auth.svelte.js';
	import { config } from '#lib/config.svelte.js';
	import { formatDateOnly } from '#lib/format.js';
	import { formatPrefs } from '#lib/format-prefs.svelte.js';
	import { deletionDay, plannedDeletionDay } from '#lib/groups/deletion.js';
	import OnlineOnly from '#lib/components/app/online-only.svelte';
	import PasswordConfirmDialog from '#lib/components/app/password-confirm-dialog.svelte';
	import SectionCard from '#lib/components/app/section-card.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { repo } from '#lib/repo/index.js';

	let open = $state(false);

	const aloneIn = $derived(
		repo.groups.groups.filter((group) => group.members.length === 1).map((group) => group.name) ??
			[]
	);

	const show = (day: string) =>
		formatDateOnly(day, formatPrefs.formatLocale ?? 'en', { dateStyle: 'medium' });
	const planned = $derived(show(plannedDeletionDay(config.current.groupDeletionGraceDays)));

	async function confirm(password: string) {
		const { deleteAt } = await deleteAccount(password);
		await goto('/landing', { replace: true });
		auth.signOut();
		toast.success(m('DangerSection.done', { date: show(deletionDay(deleteAt)) }));
	}
</script>

<SectionCard
	title={m('DangerSection.title')}
	description={m('DangerSection.description')}
	class="border-destructive/40"
>
	<OnlineOnly reason={m('DangerSection.offline')} note>
		{#snippet children({ disabled })}
			<Button variant="destructive" {disabled} onclick={() => (open = true)}>
				{m('DangerSection.action')}
			</Button>
		{/snippet}
	</OnlineOnly>
</SectionCard>

<PasswordConfirmDialog
	bind:open
	title={m('DangerSection.dialogTitle')}
	description={m('DangerSection.dialogDescription')}
	confirmLabel={m('DangerSection.confirm')}
	destructive
	onConfirm={confirm}
>
	{#snippet details()}
		<ul class="list-disc space-y-1 ps-5 text-sm text-muted-foreground">
			<li>{m('DangerSection.consequenceGrace', { date: planned })}</li>
			<li>{m('DangerSection.consequenceLeave')}</li>
			<li>{m('DangerSection.consequenceOwner')}</li>
			{#if aloneIn.length}
				<li class="font-medium text-foreground" data-testid="delete-account-groups">
					{m('DangerSection.alone', { names: aloneIn.join(', ') })}
				</li>
			{/if}
		</ul>
	{/snippet}
</PasswordConfirmDialog>
