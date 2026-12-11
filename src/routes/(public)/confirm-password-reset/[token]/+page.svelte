<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { CircleX } from '@lucide/svelte';
	import { toast } from 'svelte-sonner';
	import { auth } from '#lib/auth.svelte.js';
	import { resetPasswordSchema } from '#lib/auth-schemas.js';
	import AuthCard from '#lib/components/app/auth-card.svelte';
	import FormField from '#lib/components/app/form-field.svelte';
	import InlineError from '#lib/components/app/inline-error.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import { connectivity } from '#lib/connectivity/connectivity.svelte.js';
	import { fieldErrors } from '#lib/form-errors.js';
	import { isNetworkError, isRateLimited, pbFieldCodes } from '#lib/pb-errors.js';
	import { PASSWORD } from '#lib/rules.js';

	const t = {
		title: 'Choose a new password',
		description: 'It replaces your old one, and signs you out everywhere else.',
		password: 'New password',
		passwordHelp: `${PASSWORD.min} to ${PASSWORD.max} characters.`,
		passwordConfirm: 'Confirm new password',
		submit: 'Change password',
		done: 'Password changed. Sign in with your new password.',
		invalidTitle: 'This link has expired',
		invalid: 'The link is invalid, already used or too old. Ask for a new one.',
		newLink: 'Send a new link',
		offline: "You're offline. Changing a password needs a connection.",
		network: "Couldn't reach the server. Check your connection and try again.",
		rateLimited: 'Too many attempts. Wait a minute and try again.',
		failed: "Couldn't change the password. Try again.",
		errors: {
			passwordTooShort: `Use at least ${PASSWORD.min} characters.`,
			passwordTooLong: `Use at most ${PASSWORD.max} characters.`,
			passwordMismatch: "The passwords don't match."
		} as Record<string, string>
	};

	let values = $state({ password: '', passwordConfirm: '' });
	let errors = $state<Record<string, string>>({});
	let submitting = $state(false);
	let tokenRejected = $state(false);

	const message = (key: string | undefined) => (key ? (t.errors[key] ?? '') : '');

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const parsed = resetPasswordSchema.safeParse(values);
		if (!parsed.success) {
			errors = fieldErrors(parsed.error);
			return;
		}
		errors = {};
		submitting = true;
		try {
			await auth.confirmPasswordReset(
				page.params.token ?? '',
				parsed.data.password,
				parsed.data.passwordConfirm
			);
			toast.success(t.done);
			await goto('/sign-in', { replace: true });
		} catch (err) {
			const codes = pbFieldCodes(err);
			if (isNetworkError(err)) toast.error(t.network);
			else if (isRateLimited(err)) toast.error(t.rateLimited);
			else if (codes.token) tokenRejected = true;
			else if (codes.password) {
				// The client already checked the length; this is the server disagreeing.
				errors = { password: 'passwordTooShort' };
				values.passwordConfirm = '';
			} else toast.error(t.failed);
		} finally {
			submitting = false;
		}
	}
</script>

<svelte:head><title>Choose a new password · bananasplit</title></svelte:head>

{#if tokenRejected}
	<AuthCard title={t.invalidTitle} description={t.invalid}>
		<div class="flex flex-col items-center gap-4">
			<CircleX class="size-10 text-destructive" aria-hidden="true" />
			<Button size="lg" class="w-full" href="/forgot-password">{t.newLink}</Button>
		</div>
	</AuthCard>
{:else}
	<AuthCard title={t.title} description={t.description}>
		<form class="flex flex-col gap-4" novalidate onsubmit={submit}>
			{#if !connectivity.online}<InlineError message={t.offline} />{/if}
			<FormField
				id="password"
				label={t.password}
				description={t.passwordHelp}
				error={message(errors.password)}
			>
				{#snippet children({ id, invalid, describedBy })}
					<Input
						{id}
						type="password"
						bind:value={values.password}
						autocomplete="new-password"
						aria-invalid={invalid}
						aria-describedby={describedBy}
					/>
				{/snippet}
			</FormField>
			<FormField
				id="password-confirm"
				label={t.passwordConfirm}
				error={message(errors.passwordConfirm)}
			>
				{#snippet children({ id, invalid, describedBy })}
					<Input
						{id}
						type="password"
						bind:value={values.passwordConfirm}
						autocomplete="new-password"
						aria-invalid={invalid}
						aria-describedby={describedBy}
					/>
				{/snippet}
			</FormField>
			<Button type="submit" size="lg" class="w-full" disabled={submitting || !connectivity.online}>
				{#if submitting}<Spinner />{/if}
				{t.submit}
			</Button>
		</form>
	</AuthCard>
{/if}
