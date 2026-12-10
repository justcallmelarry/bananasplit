<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { MailCheck } from '@lucide/svelte';
	import { toast } from 'svelte-sonner';
	import { auth } from '#lib/auth.svelte.js';
	import AuthCard from '#lib/components/app/auth-card.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import { Cooldown } from '#lib/cooldown.svelte.js';
	import { safeNext, signInUrl, takeNext, urlWith } from '#lib/navigation.js';
	import { isNetworkError, isRateLimited } from '#lib/pb-errors.js';

	const t = {
		title: 'Check your inbox',
		sentTo: (email: string) =>
			`We sent a link to ${email}. Open it to finish setting up your account.`,
		sentGeneric: 'We sent you a link. Open it to finish setting up your account.',
		spam: "Can't find it? Check your spam folder, or send it again.",
		resend: 'Send the link again',
		resendIn: (s: number) => `Send again in ${s}s`,
		resent: 'Sent. It can take a minute to arrive.',
		continue: "I've confirmed my email",
		notYet: "Your email isn't confirmed yet. Open the link in the email first.",
		otherAccount: 'Use a different account',
		backToSignIn: 'Back to sign in',
		network: "Couldn't reach the server. Check your connection and try again.",
		rateLimited: 'Too many emails sent. Wait a few minutes and try again.',
		failed: "Couldn't send the email. Try again."
	};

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

	async function resend() {
		if (!email || cooldown.active) return;
		sending = true;
		try {
			await auth.requestVerification(email);
			cooldown.start();
			toast.success(t.resent);
		} catch (err) {
			if (isNetworkError(err)) toast.error(t.network);
			else if (isRateLimited(err)) toast.error(t.rateLimited);
			else toast.error(t.failed);
		} finally {
			sending = false;
		}
	}

	async function check() {
		checking = true;
		const result = await auth.refresh();
		checking = false;
		if (result === 'offline') toast.error(t.network);
		else if (result === 'signed-out') goto(signInUrl(next ?? ''));
		else if (!auth.verified) toast.info(t.notYet);
	}

	function switchAccount() {
		auth.signOut();
		goto(urlWith('/register', { next }));
	}
</script>

<svelte:head><title>Check your inbox · bananasplit</title></svelte:head>

<AuthCard title={t.title}>
	<div class="flex flex-col items-center gap-4 text-center">
		<span class="grid size-12 place-items-center rounded-full bg-accent text-accent-foreground">
			<MailCheck class="size-6" aria-hidden="true" />
		</span>
		<p>{email ? t.sentTo(email) : t.sentGeneric}</p>
		<p class="text-sm text-muted-foreground">{t.spam}</p>
		<div class="flex w-full flex-col gap-2">
			{#if auth.hasSession}
				<Button size="lg" class="w-full" onclick={check} disabled={checking}>
					{#if checking}<Spinner />{/if}
					{t.continue}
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
					{cooldown.active ? t.resendIn(cooldown.remaining) : t.resend}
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
				{t.otherAccount}
			</button>
		{:else}
			<a
				class="font-medium text-link underline-offset-4 hover:underline"
				href={signInUrl(next ?? '')}
			>
				{t.backToSignIn}
			</a>
		{/if}
	{/snippet}
</AuthCard>
