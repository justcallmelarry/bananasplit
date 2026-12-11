<script lang="ts">
	import { m } from '#lib/i18n/index.svelte.js';
	import { toast } from 'svelte-sonner';
	import { signOutEverywhere } from '#lib/api/account.js';
	import OnlineOnly from '#lib/components/app/online-only.svelte';
	import PasswordConfirmDialog from '#lib/components/app/password-confirm-dialog.svelte';
	import SectionCard from '#lib/components/app/section-card.svelte';
	import { Button } from '#lib/components/ui/button/index.js';

	let open = $state(false);

	async function confirm(password: string) {
		await signOutEverywhere(password);
		toast.success(m('SessionsSection.done'));
	}
</script>

<SectionCard title={m('SessionsSection.title')} description={m('SessionsSection.description')}>
	<OnlineOnly reason={m('SessionsSection.offline')} note>
		{#snippet children({ disabled })}
			<Button variant="outline" {disabled} onclick={() => (open = true)}>
				{m('SessionsSection.action')}
			</Button>
		{/snippet}
	</OnlineOnly>
</SectionCard>

<PasswordConfirmDialog
	bind:open
	title={m('SessionsSection.dialogTitle')}
	description={m('SessionsSection.dialogDescription')}
	confirmLabel={m('SessionsSection.confirm')}
	onConfirm={confirm}
/>
