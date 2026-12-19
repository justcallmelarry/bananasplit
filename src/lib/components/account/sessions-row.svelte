<script lang="ts">
	import { m } from '#lib/i18n/index.svelte.js';
	import { toast } from 'svelte-sonner';
	import { signOutEverywhere } from '#lib/api/account.js';
	import OnlineOnly from '#lib/components/app/online-only.svelte';
	import PasswordConfirmDialog from '#lib/components/app/password-confirm-dialog.svelte';
	import DangerZoneRow from '#lib/components/app/danger-zone-row.svelte';
	import { Button } from '#lib/components/ui/button/index.js';

	let open = $state(false);

	async function confirm(password: string) {
		await signOutEverywhere(password);
		toast.success(m('SessionsSection.done'));
	}
</script>

<DangerZoneRow title={m('SessionsSection.title')}>
	{#snippet children({ titleId })}
		<OnlineOnly reason={m('SessionsSection.offline')}>
			{#snippet children({ disabled })}
				<Button
					variant="outline"
					{disabled}
					aria-describedby={titleId}
					onclick={() => (open = true)}
				>
					{m('SessionsSection.action')}
				</Button>
			{/snippet}
		</OnlineOnly>
	{/snippet}
</DangerZoneRow>

<PasswordConfirmDialog
	bind:open
	title={m('SessionsSection.dialogTitle')}
	description={m('SessionsSection.dialogDescription')}
	confirmLabel={m('SessionsSection.confirm')}
	onConfirm={confirm}
/>
