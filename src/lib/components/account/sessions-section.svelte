<script lang="ts">
	import { toast } from 'svelte-sonner';
	import { signOutEverywhere } from '#lib/api/account.js';
	import OnlineOnly from '#lib/components/app/online-only.svelte';
	import PasswordConfirmDialog from '#lib/components/app/password-confirm-dialog.svelte';
	import SectionCard from '#lib/components/app/section-card.svelte';
	import { Button } from '#lib/components/ui/button/index.js';

	const t = {
		title: 'Sessions',
		description:
			'Signed in on a device you no longer use, or lost one? This ends every session of your account everywhere else. This device stays signed in.',
		action: 'Sign out everywhere',
		offline: 'Signing out everywhere needs a connection.',
		dialogTitle: 'Sign out everywhere?',
		dialogDescription:
			'Every other device is signed out and has to sign in again. Anything it has not synced yet stays on that device until then.',
		confirm: 'Sign out everywhere',
		done: 'Signed out everywhere else'
	};

	let open = $state(false);

	async function confirm(password: string) {
		await signOutEverywhere(password);
		toast.success(t.done);
	}
</script>

<SectionCard title={t.title} description={t.description}>
	<OnlineOnly reason={t.offline} note>
		{#snippet children({ disabled })}
			<Button variant="outline" {disabled} onclick={() => (open = true)}>{t.action}</Button>
		{/snippet}
	</OnlineOnly>
</SectionCard>

<PasswordConfirmDialog
	bind:open
	title={t.dialogTitle}
	description={t.dialogDescription}
	confirmLabel={t.confirm}
	onConfirm={confirm}
/>
