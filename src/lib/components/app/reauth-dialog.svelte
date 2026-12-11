<script lang="ts">
	import { m } from '#lib/i18n/index.svelte.js';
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
			error = m('ReauthDialog.passwordRequired');
			return;
		}
		submitting = true;
		try {
			await auth.reauthenticate(password);
			setOpen(false);
		} catch (err) {
			if (isNetworkError(err)) error = m('ReauthDialog.network');
			else if (isRateLimited(err)) error = m('ReauthDialog.rateLimited');
			else if (isBadRequest(err)) {
				error = m('ReauthDialog.wrong');
				password = '';
			} else error = m('ReauthDialog.failed');
		} finally {
			submitting = false;
		}
	}
</script>

<Dialog.Root {open} onOpenChange={setOpen}>
	<Dialog.Content data-testid="reauth-dialog">
		<Dialog.Header>
			<Dialog.Title>{m('ReauthDialog.title')}</Dialog.Title>
			<Dialog.Description>
				{m('ReauthDialog.description', { email: auth.user?.email ?? '' })}
			</Dialog.Description>
		</Dialog.Header>
		<form class="flex flex-col gap-4" novalidate onsubmit={submit}>
			{#if !connectivity.online}<InlineError message={m('ReauthDialog.offline')} />{/if}
			{#if error}<InlineError message={error} />{/if}
			<FormField id="reauth-password" label={m('ReauthDialog.password')}>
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
				{m('ReauthDialog.submit')}
			</Button>
			<Button type="button" variant="ghost" onclick={() => (confirmOther = true)}>
				{m('ReauthDialog.other')}
			</Button>
		</form>
	</Dialog.Content>
</Dialog.Root>

<ConfirmDialog
	bind:open={confirmOther}
	title={m('ReauthDialog.otherTitle')}
	description={pendingChanges.count > 0
		? m('ReauthDialog.otherDescription', {
				count: pendingChanges.count,
				changes: unsyncedChanges(pendingChanges.count)
			})
		: m('ReauthDialog.otherDescriptionClean')}
	confirmLabel={m('ReauthDialog.otherConfirm')}
	cancelLabel={m('ReauthDialog.otherCancel')}
	onConfirm={() => goto('/sign-out')}
/>
