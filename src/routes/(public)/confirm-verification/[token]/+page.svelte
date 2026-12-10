<script lang="ts">
	import { page } from '$app/state';
	import { CircleCheck, CircleX, WifiOff } from '@lucide/svelte';
	import { onMount } from 'svelte';
	import { auth } from '#lib/auth.svelte.js';
	import AuthCard from '#lib/components/app/auth-card.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import { safeNext, signInUrl, takeNext, verifyEmailUrl } from '#lib/navigation.js';
	import { isNetworkError } from '#lib/pb-errors.js';

	const t = {
		pending: 'Confirming your email…',
		doneTitle: 'Email confirmed',
		doneSignedIn: "You're all set.",
		doneSignedOut: 'Sign in to start splitting.',
		continue: 'Continue',
		signIn: 'Sign in',
		invalidTitle: 'This link has expired',
		invalid: 'The link is invalid, already used or too old. Send yourself a new one.',
		newLink: 'Send a new link',
		networkTitle: "Couldn't reach the server",
		network: 'Check your connection and try again.',
		retry: 'Try again'
	};

	type State = 'pending' | 'done' | 'invalid' | 'network';
	let state = $state<State>('pending');

	// The mailed link cannot carry `next`; on the registering device it was remembered instead.
	const next = page.url.searchParams.get('next') ?? takeNext();

	async function confirm() {
		state = 'pending';
		try {
			await auth.confirmVerification(page.params.token ?? '');
			// Pick up the verified flag for a signed-in session, whoever's token this was.
			if (auth.hasSession) await auth.refresh();
			state = 'done';
		} catch (err) {
			state = isNetworkError(err) ? 'network' : 'invalid';
		}
	}

	onMount(confirm);

	const signedIn = $derived(auth.hasSession && auth.verified);
</script>

<svelte:head><title>Confirm email · bananasplit</title></svelte:head>

{#if state === 'pending'}
	<AuthCard title={t.pending}>
		<div class="flex justify-center"><Spinner class="size-6" /></div>
	</AuthCard>
{:else if state === 'done'}
	<AuthCard title={t.doneTitle} description={signedIn ? t.doneSignedIn : t.doneSignedOut}>
		<div class="flex flex-col items-center gap-4">
			<CircleCheck class="size-10 text-success" aria-hidden="true" />
			{#if signedIn}
				<Button size="lg" class="w-full" href={safeNext(next)}>{t.continue}</Button>
			{:else}
				<Button size="lg" class="w-full" href={signInUrl(next ?? '')}>{t.signIn}</Button>
			{/if}
		</div>
	</AuthCard>
{:else if state === 'invalid'}
	<AuthCard title={t.invalidTitle} description={t.invalid}>
		<div class="flex flex-col items-center gap-4">
			<CircleX class="size-10 text-destructive" aria-hidden="true" />
			<Button size="lg" class="w-full" href={verifyEmailUrl(auth.user?.email, next)}>
				{t.newLink}
			</Button>
		</div>
	</AuthCard>
{:else}
	<AuthCard title={t.networkTitle} description={t.network}>
		<div class="flex flex-col items-center gap-4">
			<WifiOff class="size-10 text-muted-foreground" aria-hidden="true" />
			<Button size="lg" class="w-full" onclick={confirm}>{t.retry}</Button>
		</div>
	</AuthCard>
{/if}
