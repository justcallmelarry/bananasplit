<script lang="ts">
	import { m, mTry } from '#lib/i18n/index.svelte.js';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { toast } from 'svelte-sonner';
	import { auth } from '#lib/auth.svelte.js';
	import { registerSchema } from '#lib/auth-schemas.js';
	import { fieldErrors } from '#lib/form-errors.js';
	import AuthCard from '#lib/components/app/auth-card.svelte';
	import FormField from '#lib/components/app/form-field.svelte';
	import InlineError from '#lib/components/app/inline-error.svelte';
	import { connectivity } from '#lib/connectivity/connectivity.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import {
		emailFromNext,
		rememberNext,
		safeNext,
		signInUrl,
		takeNext,
		verifyEmailUrl
	} from '#lib/navigation.js';
	import { Cooldown } from '#lib/cooldown.svelte.js';
	import { PASSWORD } from '#lib/rules.js';
	import { isNetworkError, isRateLimited, pbFieldCodes } from '#lib/pb-errors.js';

	const next = $derived(page.url.searchParams.get('next'));

	let values = $state({
		name: '',
		email: emailFromNext(page.url.searchParams.get('next')),
		password: '',
		passwordConfirm: ''
	});
	let errors = $state<Record<string, string>>({});
	let submitting = $state(false);

	// Someone already signed in has nothing to do here.
	$effect(() => {
		if (!auth.hasSession) return;
		goto(auth.verified ? safeNext(next) : verifyEmailUrl(auth.user?.email, next), {
			replace: true
		});
	});

	const LIMITS = { min: PASSWORD.min, max: PASSWORD.max };
	const message = (key: string | undefined) =>
		key ? (mTry(`RegisterPage.errors.${key}`, LIMITS) ?? m('RegisterPage.errors.invalid')) : '';

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const parsed = registerSchema.safeParse(values);
		if (!parsed.success) {
			errors = fieldErrors(parsed.error);
			return;
		}
		errors = {};
		submitting = true;
		try {
			rememberNext(next);
			await auth.register(parsed.data);
			if (auth.verified) {
				// The server needs no verification, so there is nothing to carry across it.
				takeNext();
				await goto(safeNext(next), { replace: true });
				return;
			}
			// The first link was just mailed; /verify-email offers a resend after the cooldown.
			const cooldown = new Cooldown(`verify:${parsed.data.email}`);
			cooldown.start();
			cooldown.stop();
			await goto(verifyEmailUrl(parsed.data.email, next), { replace: true });
		} catch (err) {
			const codes = pbFieldCodes(err);
			if (codes.email === 'validation_not_unique') errors = { email: 'emailTaken' };
			else if (Object.keys(codes).length) {
				errors = Object.fromEntries(Object.keys(codes).map((field) => [field, 'invalid']));
			} else if (isNetworkError(err)) toast.error(m('RegisterPage.network'));
			else if (isRateLimited(err)) toast.error(m('RegisterPage.rateLimited'));
			else toast.error(m('RegisterPage.failed'));
		} finally {
			submitting = false;
		}
	}
</script>

<svelte:head><title>{m('PageTitle.register')}</title></svelte:head>

<AuthCard title={m('RegisterPage.title')} description={m('RegisterPage.description')}>
	<form class="flex flex-col gap-4" novalidate onsubmit={submit}>
		{#if !connectivity.online}<InlineError message={m('RegisterPage.offline')} />{/if}
		<FormField
			id="name"
			label={m('RegisterPage.name')}
			description={m('RegisterPage.nameHelp')}
			error={message(errors.name)}
		>
			{#snippet children({ id, invalid, describedBy })}
				<Input
					{id}
					bind:value={values.name}
					autocomplete="name"
					aria-invalid={invalid}
					aria-describedby={describedBy}
				/>
			{/snippet}
		</FormField>
		<FormField id="email" label={m('RegisterPage.email')} error={message(errors.email)}>
			{#snippet children({ id, invalid, describedBy })}
				<Input
					{id}
					type="email"
					bind:value={values.email}
					autocomplete="email"
					inputmode="email"
					aria-invalid={invalid}
					aria-describedby={describedBy}
				/>
			{/snippet}
		</FormField>
		<FormField
			id="password"
			label={m('RegisterPage.password')}
			description={m('RegisterPage.passwordHelp', { min: PASSWORD.min, max: PASSWORD.max })}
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
			label={m('RegisterPage.passwordConfirm')}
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
		<Button
			type="submit"
			size="lg"
			class="mt-1 w-full"
			disabled={submitting || !connectivity.online}
		>
			{#if submitting}<Spinner />{/if}
			{m('RegisterPage.submit')}
		</Button>
	</form>

	{#snippet footer()}
		{m('RegisterPage.haveAccount')}
		<a
			class="font-medium text-link underline-offset-4 hover:underline"
			href={signInUrl(next ?? '')}
		>
			{m('RegisterPage.signIn')}
		</a>
	{/snippet}
</AuthCard>
