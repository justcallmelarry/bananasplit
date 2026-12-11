<script lang="ts">
	import { page } from '$app/state';
	import { MailCheck } from '@lucide/svelte';
	import { toast } from 'svelte-sonner';
	import { auth } from '#lib/auth.svelte.js';
	import { forgotPasswordSchema } from '#lib/auth-schemas.js';
	import AuthCard from '#lib/components/app/auth-card.svelte';
	import FormField from '#lib/components/app/form-field.svelte';
	import InlineError from '#lib/components/app/inline-error.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import { connectivity } from '#lib/connectivity/connectivity.svelte.js';
	import { Cooldown } from '#lib/cooldown.svelte.js';
	import { fieldErrors } from '#lib/form-errors.js';
	import { isNetworkError, isRateLimited } from '#lib/pb-errors.js';

	const t = {
		title: 'Forgot your password?',
		description: "Enter your email and we'll send you a link to choose a new one.",
		email: 'Email',
		submit: 'Send reset link',
		backToSignIn: 'Back to sign in',
		sentTitle: 'Check your inbox',
		// The same text whether or not the address has an account.
		sent: (email: string) =>
			`If there is an account for ${email}, we sent it a link to reset the password. It is valid for a while, so use it soon.`,
		spam: "Can't find it? Check your spam folder, or send it again.",
		resend: 'Send the link again',
		resendIn: (s: number) => `Send again in ${s}s`,
		otherAddress: 'Use a different email',
		offline: "You're offline. Resetting a password needs a connection.",
		network: "Couldn't reach the server. Check your connection and try again.",
		rateLimited: 'Too many emails sent. Wait a few minutes and try again.',
		failed: "Couldn't send the email. Try again.",
		errors: {
			emailRequired: 'Enter your email address.',
			emailInvalid: 'Enter a valid email address, like name@example.com.'
		} as Record<string, string>
	};

	let values = $state({ email: page.url.searchParams.get('email') ?? '' });
	let errors = $state<Record<string, string>>({});
	let submitting = $state(false);
	let sentTo = $state<string | null>(null);

	// Keyed by address so a different one does not share a countdown.
	const cooldown = $derived(new Cooldown(`reset:${(sentTo ?? values.email).trim().toLowerCase()}`));
	$effect(() => () => cooldown.stop());

	const message = (key: string | undefined) => (key ? (t.errors[key] ?? '') : '');

	async function send(email: string) {
		submitting = true;
		try {
			await auth.requestPasswordReset(email);
			cooldown.start();
			sentTo = email;
		} catch (err) {
			if (isNetworkError(err)) toast.error(t.network);
			else if (isRateLimited(err)) toast.error(t.rateLimited);
			else toast.error(t.failed);
		} finally {
			submitting = false;
		}
	}

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const parsed = forgotPasswordSchema.safeParse(values);
		if (!parsed.success) {
			errors = fieldErrors(parsed.error);
			return;
		}
		errors = {};
		await send(parsed.data.email);
	}
</script>

<svelte:head><title>Forgot password · bananasplit</title></svelte:head>

{#if sentTo}
	<AuthCard title={t.sentTitle}>
		<div class="flex flex-col items-center gap-4 text-center">
			<span class="grid size-12 place-items-center rounded-full bg-accent text-accent-foreground">
				<MailCheck class="size-6" aria-hidden="true" />
			</span>
			<p data-testid="reset-sent">{t.sent(sentTo)}</p>
			<p class="text-sm text-muted-foreground">{t.spam}</p>
			<div class="flex w-full flex-col gap-2">
				<Button
					variant="outline"
					size="lg"
					class="w-full"
					onclick={() => send(sentTo ?? '')}
					disabled={submitting || cooldown.active || !connectivity.online}
				>
					{#if submitting}<Spinner />{/if}
					{cooldown.active ? t.resendIn(cooldown.remaining) : t.resend}
				</Button>
				<Button variant="ghost" size="lg" class="w-full" onclick={() => (sentTo = null)}>
					{t.otherAddress}
				</Button>
			</div>
		</div>

		{#snippet footer()}
			<a class="font-medium text-link underline-offset-4 hover:underline" href="/sign-in">
				{t.backToSignIn}
			</a>
		{/snippet}
	</AuthCard>
{:else}
	<AuthCard title={t.title} description={t.description}>
		<form class="flex flex-col gap-4" novalidate onsubmit={submit}>
			{#if !connectivity.online}<InlineError message={t.offline} />{/if}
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
			<Button
				type="submit"
				size="lg"
				class="w-full"
				disabled={submitting || cooldown.active || !connectivity.online}
			>
				{#if submitting}<Spinner />{/if}
				{cooldown.active ? t.resendIn(cooldown.remaining) : t.submit}
			</Button>
		</form>

		{#snippet footer()}
			<a class="font-medium text-link underline-offset-4 hover:underline" href="/sign-in">
				{t.backToSignIn}
			</a>
		{/snippet}
	</AuthCard>
{/if}
