<script lang="ts">
	import { toast } from 'svelte-sonner';
	import { changePassword } from '#lib/api/account.js';
	import { auth } from '#lib/auth.svelte.js';
	import { changePasswordSchema } from '#lib/auth-schemas.js';
	import FormField from '#lib/components/app/form-field.svelte';
	import OnlineOnly from '#lib/components/app/online-only.svelte';
	import SectionCard from '#lib/components/app/section-card.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import { fieldErrors } from '#lib/form-errors.js';
	import { isNetworkError, isRateLimited, pbFieldCodes } from '#lib/pb-errors.js';
	import { PASSWORD } from '#lib/rules.js';

	const t = {
		title: 'Password',
		description: 'Changing it signs you out on your other devices.',
		current: 'Current password',
		next: 'New password',
		nextHelp: `${PASSWORD.min} to ${PASSWORD.max} characters.`,
		confirm: 'Confirm new password',
		submit: 'Change password',
		done: 'Password changed. Your other devices were signed out.',
		offline: 'Changing your password needs a connection.',
		network: "Couldn't reach the server. Check your connection and try again.",
		rateLimited: 'Too many attempts. Wait a minute and try again.',
		failed: "Couldn't change the password. Try again.",
		errors: {
			passwordRequired: 'Enter your current password.',
			passwordTooShort: `Use at least ${PASSWORD.min} characters.`,
			passwordTooLong: `Use at most ${PASSWORD.max} characters.`,
			passwordMismatch: "The passwords don't match.",
			wrongPassword: 'Wrong password.'
		} as Record<string, string>
	};

	let values = $state({ currentPassword: '', password: '', passwordConfirm: '' });
	let errors = $state<Record<string, string>>({});
	let submitting = $state(false);

	const message = (key: string | undefined) => (key ? (t.errors[key] ?? '') : '');

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const parsed = changePasswordSchema.safeParse(values);
		if (!parsed.success) {
			errors = fieldErrors(parsed.error);
			return;
		}
		errors = {};
		submitting = true;
		try {
			await changePassword(auth.user!.id, parsed.data);
			// The server ended this session along with the others: sign in again with the new
			// password, which keeps the data on this device.
			await auth.reauthenticate(parsed.data.password);
			values = { currentPassword: '', password: '', passwordConfirm: '' };
			toast.success(t.done);
		} catch (err) {
			const codes = pbFieldCodes(err);
			if (codes.oldPassword) {
				errors = { currentPassword: 'wrongPassword' };
				values.currentPassword = '';
			} else if (codes.password) errors = { password: 'passwordTooShort' };
			else if (isNetworkError(err)) toast.error(t.network);
			else if (isRateLimited(err)) toast.error(t.rateLimited);
			else toast.error(t.failed);
		} finally {
			submitting = false;
		}
	}
</script>

<SectionCard title={t.title} description={t.description}>
	<form class="flex flex-col gap-4" novalidate onsubmit={submit}>
		<FormField id="current-password" label={t.current} error={message(errors.currentPassword)}>
			{#snippet children({ id, invalid, describedBy })}
				<Input
					{id}
					type="password"
					bind:value={values.currentPassword}
					autocomplete="current-password"
					class="sm:max-w-80"
					aria-invalid={invalid}
					aria-describedby={describedBy}
				/>
			{/snippet}
		</FormField>
		<FormField
			id="new-password"
			label={t.next}
			description={t.nextHelp}
			error={message(errors.password)}
		>
			{#snippet children({ id, invalid, describedBy })}
				<Input
					{id}
					type="password"
					bind:value={values.password}
					autocomplete="new-password"
					class="sm:max-w-80"
					aria-invalid={invalid}
					aria-describedby={describedBy}
				/>
			{/snippet}
		</FormField>
		<FormField id="new-password-confirm" label={t.confirm} error={message(errors.passwordConfirm)}>
			{#snippet children({ id, invalid, describedBy })}
				<Input
					{id}
					type="password"
					bind:value={values.passwordConfirm}
					autocomplete="new-password"
					class="sm:max-w-80"
					aria-invalid={invalid}
					aria-describedby={describedBy}
				/>
			{/snippet}
		</FormField>
		<div>
			<OnlineOnly reason={t.offline} note>
				{#snippet children({ disabled })}
					<Button type="submit" disabled={submitting || disabled}>
						{#if submitting}<Spinner />{/if}
						{t.submit}
					</Button>
				{/snippet}
			</OnlineOnly>
		</div>
	</form>
</SectionCard>
