<script lang="ts">
	import { goto } from '$app/navigation';
	import { auth } from '#lib/auth.svelte.js';
	import { connectivity } from '#lib/connectivity/connectivity.svelte.js';
	import { isBadRequest, isNetworkError, isRateLimited } from '#lib/pb-errors.js';
	import { pendingChanges, unsyncedChanges } from '#lib/pending-changes.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import ConfirmDialog from './confirm-dialog.svelte';
	import FormField from './form-field.svelte';
	import InlineError from './inline-error.svelte';

	const t = {
		title: 'Sign in again',
		description: (email: string) =>
			`Your session needs renewing before bananasplit can sync. Sign in as ${email} to carry on. Nothing on this device is lost.`,
		password: 'Password',
		passwordRequired: 'Enter your password.',
		submit: 'Sign in',
		offline: "You're offline. Signing in needs a connection.",
		wrong: 'Wrong password.',
		network: "Couldn't reach the server. Check your connection and try again.",
		rateLimited: 'Too many attempts. Wait a minute and try again.',
		failed: "Couldn't sign in. Try again.",
		other: 'Use a different account',
		otherTitle: 'Sign in as someone else?',
		otherConfirm: 'Discard and sign out',
		otherCancel: 'Stay signed in',
		otherDescription: (count: number) =>
			count > 0
				? `This device has ${unsyncedChanges(count)} that ${count === 1 ? 'has' : 'have'} not reached the server. Signing out discards ${count === 1 ? 'it' : 'them'} for good, along with the data stored for this account.`
				: 'Signing out removes the data stored on this device for this account. You can sync it again by signing back in.'
	};

	let password = $state('');
	let error = $state('');
	let submitting = $state(false);
	let confirmOther = $state(false);

	const open = $derived(auth.reauthPrompt && auth.hasSession);

	function setOpen(value: boolean) {
		auth.reauthPrompt = value;
		if (!value) {
			password = '';
			error = '';
		}
	}

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		error = '';
		if (!password) {
			error = t.passwordRequired;
			return;
		}
		submitting = true;
		try {
			await auth.reauthenticate(password);
			setOpen(false);
		} catch (err) {
			if (isNetworkError(err)) error = t.network;
			else if (isRateLimited(err)) error = t.rateLimited;
			else if (isBadRequest(err)) {
				error = t.wrong;
				password = '';
			} else error = t.failed;
		} finally {
			submitting = false;
		}
	}
</script>

<Dialog.Root {open} onOpenChange={setOpen}>
	<Dialog.Content data-testid="reauth-dialog">
		<Dialog.Header>
			<Dialog.Title>{t.title}</Dialog.Title>
			<Dialog.Description>{t.description(auth.user?.email ?? '')}</Dialog.Description>
		</Dialog.Header>
		<form class="flex flex-col gap-4" novalidate onsubmit={submit}>
			{#if !connectivity.online}<InlineError message={t.offline} />{/if}
			{#if error}<InlineError message={error} />{/if}
			<FormField id="reauth-password" label={t.password}>
				{#snippet children({ id, invalid, describedBy })}
					<Input
						{id}
						type="password"
						bind:value={password}
						autocomplete="current-password"
						aria-invalid={invalid}
						aria-describedby={describedBy}
					/>
				{/snippet}
			</FormField>
			<Button type="submit" disabled={submitting || !connectivity.online}>
				{#if submitting}<Spinner />{/if}
				{t.submit}
			</Button>
			<Button type="button" variant="ghost" onclick={() => (confirmOther = true)}>
				{t.other}
			</Button>
		</form>
	</Dialog.Content>
</Dialog.Root>

<ConfirmDialog
	bind:open={confirmOther}
	title={t.otherTitle}
	description={t.otherDescription(pendingChanges.count)}
	confirmLabel={t.otherConfirm}
	cancelLabel={t.otherCancel}
	onConfirm={() => goto('/sign-out')}
/>
