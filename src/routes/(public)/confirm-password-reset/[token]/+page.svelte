<script lang="ts">
	import { m, mTry } from '#lib/i18n/index.svelte.js';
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

	let values = $state({ password: '', passwordConfirm: '' });
	let errors = $state<Record<string, string>>({});
	let submitting = $state(false);
	let tokenRejected = $state(false);

	const LIMITS = { min: PASSWORD.min, max: PASSWORD.max };
	const message = (key: string | undefined) =>
		key ? (mTry(`ConfirmPasswordResetPage.errors.${key}`, LIMITS) ?? '') : '';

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
			const outcome = await auth.confirmPasswordReset(
				page.params.token ?? '',
				parsed.data.password,
				parsed.data.passwordConfirm
			);
			if (outcome === 'kept') {
				toast.success(m('ConfirmPasswordResetPage.doneSignedIn'));
				await goto('/groups', { replace: true });
			} else {
				toast.success(m('ConfirmPasswordResetPage.done'));
				await goto('/sign-in', { replace: true });
			}
		} catch (err) {
			const codes = pbFieldCodes(err);
			if (isNetworkError(err)) toast.error(m('ConfirmPasswordResetPage.network'));
			else if (isRateLimited(err)) toast.error(m('ConfirmPasswordResetPage.rateLimited'));
			else if (codes.token) tokenRejected = true;
			else if (codes.password) {
				// The client already checked the length; this is the server disagreeing.
				errors = { password: 'passwordTooShort' };
				values.passwordConfirm = '';
			} else toast.error(m('ConfirmPasswordResetPage.failed'));
		} finally {
			submitting = false;
		}
	}
</script>

<svelte:head><title>{m('PageTitle.chooseANewPassword')}</title></svelte:head>

{#if tokenRejected}
	<AuthCard
		title={m('ConfirmPasswordResetPage.invalidTitle')}
		description={m('ConfirmPasswordResetPage.invalid')}
	>
		<div class="flex flex-col items-center gap-4">
			<CircleX class="size-10 text-destructive" aria-hidden="true" />
			<Button size="lg" class="w-full" href="/forgot-password">
				{m('ConfirmPasswordResetPage.newLink')}
			</Button>
		</div>
	</AuthCard>
{:else}
	<AuthCard
		title={m('ConfirmPasswordResetPage.title')}
		description={m('ConfirmPasswordResetPage.description')}
	>
		<form class="flex flex-col gap-4" novalidate onsubmit={submit}>
			{#if !connectivity.online}<InlineError message={m('ConfirmPasswordResetPage.offline')} />{/if}
			<FormField
				id="password"
				label={m('ConfirmPasswordResetPage.password')}
				description={m('ConfirmPasswordResetPage.passwordHelp', {
					min: PASSWORD.min,
					max: PASSWORD.max
				})}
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
				label={m('ConfirmPasswordResetPage.passwordConfirm')}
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
				{m('ConfirmPasswordResetPage.submit')}
			</Button>
		</form>
	</AuthCard>
{/if}
