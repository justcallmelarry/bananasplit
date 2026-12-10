<script lang="ts">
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
	import { rememberNext, safeNext, signInUrl, verifyEmailUrl } from '#lib/navigation.js';
	import { Cooldown } from '#lib/cooldown.svelte.js';
	import { PASSWORD } from '#lib/rules.js';
	import { isNetworkError, isRateLimited, pbFieldCodes } from '#lib/pb-errors.js';

	const t = {
		title: 'Create your account',
		description: 'Split expenses with friends, on any device.',
		name: 'Name',
		nameHelp: 'Shown to people in your groups.',
		email: 'Email',
		password: 'Password',
		passwordHelp: `${PASSWORD.min} to ${PASSWORD.max} characters.`,
		passwordConfirm: 'Confirm password',
		submit: 'Create account',
		haveAccount: 'Already have an account?',
		signIn: 'Sign in',
		network: "Couldn't reach the server. Check your connection and try again.",
		offline: "You're offline. Creating an account needs a connection.",
		rateLimited: 'Too many attempts. Wait a minute and try again.',
		failed: "Couldn't create the account. Try again.",
		errors: {
			nameRequired: 'Enter your name.',
			nameTooLong: 'Use at most 50 characters.',
			emailRequired: 'Enter your email address.',
			emailInvalid: 'Enter a valid email address, like name@example.com.',
			emailTaken: "This email can't be used to register. Try signing in instead.",
			passwordTooShort: `Use at least ${PASSWORD.min} characters.`,
			passwordTooLong: `Use at most ${PASSWORD.max} characters.`,
			passwordMismatch: "The passwords don't match.",
			invalid: 'Check this field.'
		} as Record<string, string>
	};

	const next = $derived(page.url.searchParams.get('next'));

	let values = $state({ name: '', email: '', password: '', passwordConfirm: '' });
	let errors = $state<Record<string, string>>({});
	let submitting = $state(false);

	// Someone already signed in has nothing to do here.
	$effect(() => {
		if (!auth.hasSession) return;
		goto(auth.verified ? safeNext(next) : verifyEmailUrl(auth.user?.email, next), {
			replace: true
		});
	});

	const message = (key: string | undefined) => (key ? (t.errors[key] ?? t.errors.invalid) : '');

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
			} else if (isNetworkError(err)) toast.error(t.network);
			else if (isRateLimited(err)) toast.error(t.rateLimited);
			else toast.error(t.failed);
		} finally {
			submitting = false;
		}
	}
</script>

<svelte:head><title>Register · bananasplit</title></svelte:head>

<AuthCard title={t.title} description={t.description}>
	<form class="flex flex-col gap-4" novalidate onsubmit={submit}>
		{#if !connectivity.online}<InlineError message={t.offline} />{/if}
		<FormField id="name" label={t.name} description={t.nameHelp} error={message(errors.name)}>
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
		<FormField id="email" label={t.email} error={message(errors.email)}>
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
		<Button
			type="submit"
			size="lg"
			class="mt-1 w-full"
			disabled={submitting || !connectivity.online}
		>
			{#if submitting}<Spinner />{/if}
			{t.submit}
		</Button>
	</form>

	{#snippet footer()}
		{t.haveAccount}
		<a
			class="font-medium text-link underline-offset-4 hover:underline"
			href={signInUrl(next ?? '')}
		>
			{t.signIn}
		</a>
	{/snippet}
</AuthCard>
