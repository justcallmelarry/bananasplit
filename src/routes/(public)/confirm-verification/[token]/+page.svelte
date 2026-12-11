<script lang="ts">
	import { m } from '#lib/i18n/index.svelte.js';
	import { page } from '$app/state';
	import { CircleCheck, CircleX, WifiOff } from '@lucide/svelte';
	import { onMount } from 'svelte';
	import { auth } from '#lib/auth.svelte.js';
	import AuthCard from '#lib/components/app/auth-card.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import { safeNext, signInUrl, takeNext, verifyEmailUrl } from '#lib/navigation.js';
	import { isNetworkError } from '#lib/pb-errors.js';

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

<svelte:head><title>{m('PageTitle.confirmEmail')}</title></svelte:head>

{#if state === 'pending'}
	<AuthCard title={m('ConfirmVerificationPage.pending')}>
		<div class="flex justify-center"><Spinner class="size-6" /></div>
	</AuthCard>
{:else if state === 'done'}
	<AuthCard
		title={m('ConfirmVerificationPage.doneTitle')}
		description={signedIn
			? m('ConfirmVerificationPage.doneSignedIn')
			: m('ConfirmVerificationPage.doneSignedOut')}
	>
		<div class="flex flex-col items-center gap-4">
			<CircleCheck class="size-10 text-success" aria-hidden="true" />
			{#if signedIn}
				<Button size="lg" class="w-full" href={safeNext(next)}>
					{m('CreateFromReceipt.Dialog.continue')}
				</Button>
			{:else}
				<Button size="lg" class="w-full" href={signInUrl(next ?? '')}>
					{m('ConfirmVerificationPage.signIn')}
				</Button>
			{/if}
		</div>
	</AuthCard>
{:else if state === 'invalid'}
	<AuthCard
		title={m('ConfirmVerificationPage.invalidTitle')}
		description={m('ConfirmVerificationPage.invalid')}
	>
		<div class="flex flex-col items-center gap-4">
			<CircleX class="size-10 text-destructive" aria-hidden="true" />
			<Button size="lg" class="w-full" href={verifyEmailUrl(auth.user?.email, next)}>
				{m('ConfirmVerificationPage.newLink')}
			</Button>
		</div>
	</AuthCard>
{:else}
	<AuthCard
		title={m('ConfirmVerificationPage.networkTitle')}
		description={m('ConfirmVerificationPage.network')}
	>
		<div class="flex flex-col items-center gap-4">
			<WifiOff class="size-10 text-muted-foreground" aria-hidden="true" />
			<Button size="lg" class="w-full" onclick={confirm}>{m('Errors.retry')}</Button>
		</div>
	</AuthCard>
{/if}
