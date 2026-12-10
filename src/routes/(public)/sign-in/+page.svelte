<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { toast } from 'svelte-sonner';
	import { auth } from '#lib/auth.svelte.js';
	import { signInSchema } from '#lib/auth-schemas.js';
	import { fieldErrors } from '#lib/form-errors.js';
	import AuthCard from '#lib/components/app/auth-card.svelte';
	import FormField from '#lib/components/app/form-field.svelte';
	import InlineError from '#lib/components/app/inline-error.svelte';
	import { connectivity } from '#lib/connectivity/connectivity.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import { rememberNext, safeNext, urlWith, verifyEmailUrl } from '#lib/navigation.js';
	import { isBadRequest, isNetworkError, isRateLimited } from '#lib/pb-errors.js';

	const t = {
		title: 'Welcome back',
		description: 'Sign in to see your groups and balances.',
		email: 'Email',
		password: 'Password',
		forgot: 'Forgot your password?',
		submit: 'Sign in',
		noAccount: 'New to bananasplit?',
		register: 'Create an account',
		// The same message for an unknown email and a wrong password, so it reveals neither.
		invalidCredentials: 'Invalid email or password.',
		network: "Couldn't reach the server. Check your connection and try again.",
		offline: "You're offline. Signing in needs a connection.",
		rateLimited: 'Too many attempts. Wait a minute and try again.',
		failed: "Couldn't sign in. Try again.",
		errors: {
			emailRequired: 'Enter your email address.',
			emailInvalid: 'Enter a valid email address, like name@example.com.',
			passwordRequired: 'Enter your password.'
		} as Record<string, string>
	};

	const next = $derived(page.url.searchParams.get('next'));

	let values = $state({ email: '', password: '' });
	let errors = $state<Record<string, string>>({});
	let formError = $state('');
	let submitting = $state(false);
	// Not reactive: the effect below must not re-run (and navigate twice) when a submit ends.
	let signingIn = false;

	function proceed() {
		if (auth.verified) {
			goto(safeNext(next), { replace: true });
		} else {
			// The verification link can't carry `next`; confirming on this device picks it up.
			rememberNext(next);
			goto(verifyEmailUrl(auth.user?.email, next), { replace: true });
		}
	}

	// Already signed in (another tab, or the back button): nothing to do here.
	$effect(() => {
		if (auth.hasSession && !signingIn) proceed();
	});

	const message = (key: string | undefined) => (key ? (t.errors[key] ?? '') : '');

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		formError = '';
		const parsed = signInSchema.safeParse(values);
		if (!parsed.success) {
			errors = fieldErrors(parsed.error);
			return;
		}
		errors = {};
		submitting = true;
		signingIn = true;
		try {
			await auth.signIn(parsed.data.email, parsed.data.password);
			proceed();
		} catch (err) {
			signingIn = false;
			if (isNetworkError(err)) toast.error(t.network);
			else if (isRateLimited(err)) toast.error(t.rateLimited);
			else if (isBadRequest(err)) {
				formError = t.invalidCredentials;
				values.password = '';
			} else toast.error(t.failed);
		} finally {
			submitting = false;
		}
	}
</script>

<svelte:head><title>Sign in · bananasplit</title></svelte:head>

<AuthCard title={t.title} description={t.description}>
	<form class="flex flex-col gap-4" novalidate onsubmit={submit}>
		{#if !connectivity.online}<InlineError message={t.offline} />{/if}
		{#if formError}<InlineError message={formError} />{/if}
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
		<FormField id="password" label={t.password} error={message(errors.password)}>
			{#snippet children({ id, invalid, describedBy })}
				<Input
					{id}
					type="password"
					bind:value={values.password}
					autocomplete="current-password"
					aria-invalid={invalid}
					aria-describedby={describedBy}
				/>
			{/snippet}
		</FormField>
		<a
			class="-mt-1 self-end text-sm font-medium text-link underline-offset-4 hover:underline"
			href={urlWith('/forgot-password', { email: values.email.trim() })}
		>
			{t.forgot}
		</a>
		<Button type="submit" size="lg" class="w-full" disabled={submitting || !connectivity.online}>
			{#if submitting}<Spinner />{/if}
			{t.submit}
		</Button>
	</form>

	{#snippet footer()}
		{t.noAccount}
		<a
			class="font-medium text-link underline-offset-4 hover:underline"
			href={urlWith('/register', { next })}
		>
			{t.register}
		</a>
	{/snippet}
</AuthCard>
