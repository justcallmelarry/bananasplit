<script lang="ts">
	import { m } from '#lib/i18n/index.svelte.js';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { MailCheck } from '@lucide/svelte';
	import { toast } from 'svelte-sonner';
	import { auth } from '#lib/auth.svelte.js';
	import AuthCard from '#lib/components/app/auth-card.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import { config } from '#lib/config.svelte.js';
	import { Cooldown } from '#lib/cooldown.svelte.js';
	import { safeNext, signInUrl, takeNext, urlWith } from '#lib/navigation.js';
	import { isNetworkError, isRateLimited } from '#lib/pb-errors.js';

	const next = $derived(page.url.searchParams.get('next'));
	const email = $derived(page.url.searchParams.get('email') || auth.user?.email || '');

	// Keyed by address so switching accounts does not share a countdown.
	const cooldown = $derived(new Cooldown(`verify:${email}`));
	$effect(() => () => cooldown.stop());

	let sending = $state(false);
	let checking = $state(false);

	function proceed() {
		goto(safeNext(next ?? takeNext()), { replace: true });
	}

	// Verified elsewhere (another tab updates the stored session) or already verified.
	$effect(() => {
		if (auth.hasSession && auth.verified) proceed();
	});

	// A session from before the server stopped requiring verification: the server verified the
	// account at start, so fetching the session again shows it.
	$effect(() => {
		if (auth.hasSession && !auth.verified && !config.current.requireEmailVerification) {
			void auth.refresh();
		}
	});

	async function resend() {
		if (!email || cooldown.active) return;
		sending = true;
		try {
			await auth.requestVerification(email);
			cooldown.start();
			toast.success(m('VerifyEmailPage.resent'));
		} catch (err) {
			if (isNetworkError(err)) toast.error(m('VerifyEmailPage.network'));
			else if (isRateLimited(err)) toast.error(m('VerifyEmailPage.rateLimited'));
			else toast.error(m('VerifyEmailPage.failed'));
		} finally {
			sending = false;
		}
	}

	async function check() {
		checking = true;
		const result = await auth.refresh();
		checking = false;
		if (result === 'offline') toast.error(m('VerifyEmailPage.network'));
		else if (result === 'signed-out') goto(signInUrl(next ?? ''));
		else if (!auth.verified) toast.info(m('VerifyEmailPage.notYet'));
	}

	function switchAccount() {
		auth.signOut();
		goto(urlWith('/register', { next }));
	}
</script>

<svelte:head><title>{m('PageTitle.checkYourInbox')}</title></svelte:head>

<AuthCard title={m('VerifyEmailPage.title')}>
	<div class="flex flex-col items-center gap-4 text-center">
		<span class="grid size-12 place-items-center rounded-full bg-accent text-accent-foreground">
			<MailCheck class="size-6" aria-hidden="true" />
		</span>
		<p>{email ? m('VerifyEmailPage.sentTo', { email }) : m('VerifyEmailPage.sentGeneric')}</p>
		<p class="text-sm text-muted-foreground">{m('VerifyEmailPage.spam')}</p>
		<div class="flex w-full flex-col gap-2">
			{#if auth.hasSession}
				<Button size="lg" class="w-full" onclick={check} disabled={checking}>
					{#if checking}<Spinner />{/if}
					{m('VerifyEmailPage.continue')}
				</Button>
			{/if}
			{#if email}
				<Button
					variant={auth.hasSession ? 'outline' : 'default'}
					size="lg"
					class="w-full"
					onclick={resend}
					disabled={sending || cooldown.active}
				>
					{#if sending}<Spinner />{/if}
					{cooldown.active
						? m('VerifyEmailPage.resendIn', { s: cooldown.remaining })
						: m('VerifyEmailPage.resend')}
				</Button>
			{/if}
		</div>
	</div>

	{#snippet footer()}
		{#if auth.hasSession}
			<button
				type="button"
				class="font-medium text-link underline-offset-4 hover:underline"
				onclick={switchAccount}
			>
				{m('VerifyEmailPage.otherAccount')}
			</button>
		{:else}
			<a
				class="font-medium text-link underline-offset-4 hover:underline"
				href={signInUrl(next ?? '')}
			>
				{m('VerifyEmailPage.backToSignIn')}
			</a>
		{/if}
	{/snippet}
</AuthCard>
