<script lang="ts">
	import { page } from '$app/state';
	import { CircleCheck, CircleX } from '@lucide/svelte';
	import { getTokenPayload } from 'pocketbase';
	import { toast } from 'svelte-sonner';
	import { confirmEmailChange } from '#lib/api/account.js';
	import { auth } from '#lib/auth.svelte.js';
	import { confirmPasswordSchema } from '#lib/auth-schemas.js';
	import AuthCard from '#lib/components/app/auth-card.svelte';
	import FormField from '#lib/components/app/form-field.svelte';
	import InlineError from '#lib/components/app/inline-error.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import { connectivity } from '#lib/connectivity/connectivity.svelte.js';
	import { isNetworkError, isRateLimited, pbFieldCodes } from '#lib/pb-errors.js';

	const t = {
		title: 'Confirm your new email',
		description: (email: string) => `Enter your password to make ${email} your sign-in address.`,
		descriptionUnknown: 'Enter your password to confirm the change.',
		password: 'Your password',
		submit: 'Confirm new email',
		doneTitle: 'Email changed',
		doneSignedIn: (email: string) => `You now sign in with ${email}. This device stays signed in.`,
		doneSignedOut: 'Sign in with your new address.',
		continue: 'Open the app',
		signIn: 'Sign in',
		invalidTitle: 'This link has expired',
		invalid: 'The link is invalid, already used or too old. Ask for a new one from your account.',
		account: 'Go to your account',
		required: 'Enter your password.',
		wrong: 'Wrong password.',
		offline: "You're offline. Confirming needs a connection.",
		network: "Couldn't reach the server. Check your connection and try again.",
		rateLimited: 'Too many attempts. Wait a minute and try again.',
		failed: "Couldn't confirm the change. Try again."
	};

	const token = $derived(page.params.token ?? '');
	const claims = $derived(getTokenPayload(token) as { id?: string; newEmail?: string });

	let password = $state('');
	let fieldError = $state('');
	let submitting = $state(false);
	let view = $state<'form' | 'done' | 'invalid'>('form');
	let keptSession = $state(false);

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		if (!confirmPasswordSchema.safeParse({ password }).success) {
			fieldError = t.required;
			return;
		}
		fieldError = '';
		submitting = true;
		try {
			await confirmEmailChange(token, password);
			view = 'done';
			// The change ended every session of the account. This device's one is replaced at once
			// when it is the same account, which keeps the data stored here.
			if (auth.hasSession && claims.id === auth.user?.id && claims.newEmail) {
				await auth.reauthenticate(password, claims.newEmail).then(
					() => (keptSession = true),
					() => {}
				);
			}
		} catch (err) {
			const codes = pbFieldCodes(err);
			if (isNetworkError(err)) toast.error(t.network);
			else if (isRateLimited(err)) toast.error(t.rateLimited);
			else if (codes.password) {
				fieldError = t.wrong;
				password = '';
			} else if (codes.token) view = 'invalid';
			else toast.error(t.failed);
		} finally {
			submitting = false;
		}
	}
</script>

<svelte:head><title>Confirm new email · bananasplit</title></svelte:head>

{#if view === 'done'}
	<AuthCard
		title={t.doneTitle}
		description={keptSession ? t.doneSignedIn(claims.newEmail ?? '') : t.doneSignedOut}
	>
		<div class="flex flex-col items-center gap-4">
			<CircleCheck class="size-10 text-success" aria-hidden="true" />
			{#if keptSession}
				<Button size="lg" class="w-full" href="/account">{t.account}</Button>
			{:else}
				<Button size="lg" class="w-full" href="/sign-in">{t.signIn}</Button>
			{/if}
		</div>
	</AuthCard>
{:else if view === 'invalid' || !claims.newEmail}
	<AuthCard title={t.invalidTitle} description={t.invalid}>
		<div class="flex flex-col items-center gap-4">
			<CircleX class="size-10 text-destructive" aria-hidden="true" />
			<Button size="lg" class="w-full" href="/account">{t.account}</Button>
		</div>
	</AuthCard>
{:else}
	<AuthCard title={t.title} description={t.description(claims.newEmail)}>
		<form class="flex flex-col gap-4" novalidate onsubmit={submit}>
			{#if !connectivity.online}<InlineError message={t.offline} />{/if}
			<FormField id="password" label={t.password} error={fieldError}>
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
			<Button type="submit" size="lg" class="w-full" disabled={submitting || !connectivity.online}>
				{#if submitting}<Spinner />{/if}
				{t.submit}
			</Button>
		</form>
	</AuthCard>
{/if}
