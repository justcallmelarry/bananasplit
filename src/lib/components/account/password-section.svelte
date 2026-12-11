<script lang="ts">
	import { m, mTry } from '#lib/i18n/index.svelte.js';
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

	let values = $state({ currentPassword: '', password: '', passwordConfirm: '' });
	let errors = $state<Record<string, string>>({});
	let submitting = $state(false);

	const LIMITS = { min: PASSWORD.min, max: PASSWORD.max };
	const message = (key: string | undefined) =>
		key ? (mTry(`PasswordSection.errors.${key}`, LIMITS) ?? '') : '';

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
			toast.success(m('PasswordSection.done'));
		} catch (err) {
			const codes = pbFieldCodes(err);
			if (codes.oldPassword) {
				errors = { currentPassword: 'wrongPassword' };
				values.currentPassword = '';
			} else if (codes.password) errors = { password: 'passwordTooShort' };
			else if (isNetworkError(err)) toast.error(m('PasswordSection.network'));
			else if (isRateLimited(err)) toast.error(m('PasswordSection.rateLimited'));
			else toast.error(m('PasswordSection.failed'));
		} finally {
			submitting = false;
		}
	}
</script>

<SectionCard title={m('PasswordSection.title')} description={m('PasswordSection.description')}>
	<form class="flex flex-col gap-4" novalidate onsubmit={submit}>
		<FormField
			id="current-password"
			label={m('PasswordSection.current')}
			error={message(errors.currentPassword)}
		>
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
			label={m('PasswordSection.next')}
			description={m('PasswordSection.nextHelp', { min: PASSWORD.min, max: PASSWORD.max })}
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
		<FormField
			id="new-password-confirm"
			label={m('PasswordSection.confirm')}
			error={message(errors.passwordConfirm)}
		>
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
			<OnlineOnly reason={m('PasswordSection.offline')} note>
				{#snippet children({ disabled })}
					<Button type="submit" disabled={submitting || disabled}>
						{#if submitting}<Spinner />{/if}
						{m('PasswordSection.submit')}
					</Button>
				{/snippet}
			</OnlineOnly>
		</div>
	</form>
</SectionCard>
