<script lang="ts">
	import { goto } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import { deleteAccount } from '#lib/api/account.js';
	import { auth } from '#lib/auth.svelte.js';
	import OnlineOnly from '#lib/components/app/online-only.svelte';
	import PasswordConfirmDialog from '#lib/components/app/password-confirm-dialog.svelte';
	import SectionCard from '#lib/components/app/section-card.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { repo } from '#lib/repo/index.js';

	const t = {
		title: 'Delete account',
		description:
			'Removes your account for good. Your expenses and balances stay in your groups, under your name as a guest.',
		action: 'Delete my account',
		offline: 'Deleting your account needs a connection.',
		dialogTitle: 'Delete your account?',
		dialogDescription: 'This cannot be undone. Enter your password to confirm.',
		consequences: [
			'You leave every group. Your participant stays, as a guest, so expenses and balances do not change.',
			'In a group you own, the member who joined first takes over as owner.'
		],
		alone: (names: string) =>
			`These groups have no one else in them, so they are deleted with everything in them: ${names}.`,
		confirm: 'Delete account',
		done: 'Your account was deleted'
	};

	let open = $state(false);

	const aloneIn = $derived(
		repo.groups.groups.filter((group) => group.members.length === 1).map((group) => group.name) ??
			[]
	);

	async function confirm(password: string) {
		await deleteAccount(password);
		await goto('/landing', { replace: true });
		auth.signOut();
		toast.success(t.done);
	}
</script>

<SectionCard title={t.title} description={t.description} class="border-destructive/40">
	<OnlineOnly reason={t.offline} note>
		{#snippet children({ disabled })}
			<Button variant="destructive" {disabled} onclick={() => (open = true)}>{t.action}</Button>
		{/snippet}
	</OnlineOnly>
</SectionCard>

<PasswordConfirmDialog
	bind:open
	title={t.dialogTitle}
	description={t.dialogDescription}
	confirmLabel={t.confirm}
	destructive
	onConfirm={confirm}
>
	{#snippet details()}
		<ul class="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
			{#each t.consequences as line (line)}<li>{line}</li>{/each}
			{#if aloneIn.length}
				<li class="font-medium text-foreground" data-testid="delete-account-groups">
					{t.alone(aloneIn.join(', '))}
				</li>
			{/if}
		</ul>
	{/snippet}
</PasswordConfirmDialog>
