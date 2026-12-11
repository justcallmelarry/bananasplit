<script lang="ts">
	import { m } from '#lib/i18n/index.svelte.js';
	import type { Snippet } from 'svelte';
	import { confirmPasswordSchema } from '#lib/auth-schemas.js';
	import FormField from '#lib/components/app/form-field.svelte';
	import InlineError from '#lib/components/app/inline-error.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import { connectivity } from '#lib/connectivity/connectivity.svelte.js';
	import { isNetworkError, isRateLimited, pbFieldCodes } from '#lib/pb-errors.js';

	/**
	 * Asks for the account password before an action that changes the account for good. `onConfirm`
	 * gets the password and throws to refuse it; a wrong password shows under the field, anything
	 * else as a message above it. The dialog closes when it resolves.
	 */
	let {
		open = $bindable(false),
		title,
		description,
		details,
		confirmLabel,
		destructive = false,
		onConfirm
	}: {
		open?: boolean;
		title: string;
		description: string;
		details?: Snippet;
		confirmLabel: string;
		destructive?: boolean;
		onConfirm: (password: string) => Promise<void>;
	} = $props();

	let password = $state('');
	let fieldError = $state('');
	let error = $state('');
	let submitting = $state(false);

	$effect(() => {
		if (!open) {
			password = '';
			fieldError = '';
			error = '';
		}
	});

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const parsed = confirmPasswordSchema.safeParse({ password });
		if (!parsed.success) {
			fieldError = m('PasswordConfirmDialog.required');
			return;
		}
		fieldError = '';
		error = '';
		submitting = true;
		try {
			await onConfirm(parsed.data.password);
			open = false;
		} catch (err) {
			if (isNetworkError(err)) error = m('PasswordConfirmDialog.network');
			else if (isRateLimited(err)) error = m('PasswordConfirmDialog.rateLimited');
			else if (pbFieldCodes(err).password) {
				fieldError = m('PasswordConfirmDialog.wrong');
				password = '';
			} else error = m('PasswordConfirmDialog.failed');
		} finally {
			submitting = false;
		}
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content>
		<Dialog.Header>
			<Dialog.Title>{title}</Dialog.Title>
			<Dialog.Description>{description}</Dialog.Description>
		</Dialog.Header>
		{@render details?.()}
		<form class="flex flex-col gap-4" novalidate onsubmit={submit}>
			{#if !connectivity.online}<InlineError message={m('PasswordConfirmDialog.offline')} />{/if}
			{#if error}<InlineError message={error} />{/if}
			<FormField
				id="confirm-password"
				label={m('PasswordConfirmDialog.password')}
				error={fieldError}
			>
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
			<Dialog.Footer>
				<Button type="button" variant="outline" onclick={() => (open = false)}>
					{m('GroupForm.Settings.cancel')}
				</Button>
				<Button
					type="submit"
					variant={destructive ? 'destructive' : 'default'}
					disabled={submitting || !connectivity.online}
				>
					{#if submitting}<Spinner />{/if}
					{confirmLabel}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
