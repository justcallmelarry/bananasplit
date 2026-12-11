<script lang="ts">
	import { m, mTry } from '#lib/i18n/index.svelte.js';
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

	let values = $state({ email: page.url.searchParams.get('email') ?? '' });
	let errors = $state<Record<string, string>>({});
	let submitting = $state(false);
	let sentTo = $state<string | null>(null);

	// Keyed by address so a different one does not share a countdown.
	const cooldown = $derived(new Cooldown(`reset:${(sentTo ?? values.email).trim().toLowerCase()}`));
	$effect(() => () => cooldown.stop());

	const message = (key: string | undefined) =>
		key ? (mTry(`ForgotPasswordPage.errors.${key}`) ?? '') : '';

	async function send(email: string) {
		submitting = true;
		try {
			await auth.requestPasswordReset(email);
			cooldown.start();
			sentTo = email;
		} catch (err) {
			if (isNetworkError(err)) toast.error(m('ForgotPasswordPage.network'));
			else if (isRateLimited(err)) toast.error(m('ForgotPasswordPage.rateLimited'));
			else toast.error(m('ForgotPasswordPage.failed'));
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

<svelte:head><title>{m('PageTitle.forgotPassword')}</title></svelte:head>

{#if sentTo}
	<AuthCard title={m('ForgotPasswordPage.sentTitle')}>
		<div class="flex flex-col items-center gap-4 text-center">
			<span class="grid size-12 place-items-center rounded-full bg-accent text-accent-foreground">
				<MailCheck class="size-6" aria-hidden="true" />
			</span>
			<p data-testid="reset-sent">{m('ForgotPasswordPage.sent', { email: sentTo })}</p>
			<p class="text-sm text-muted-foreground">{m('ForgotPasswordPage.spam')}</p>
			<div class="flex w-full flex-col gap-2">
				<Button
					variant="outline"
					size="lg"
					class="w-full"
					onclick={() => send(sentTo ?? '')}
					disabled={submitting || cooldown.active || !connectivity.online}
				>
					{#if submitting}<Spinner />{/if}
					{cooldown.active
						? m('ForgotPasswordPage.resendIn', { s: cooldown.remaining })
						: m('ForgotPasswordPage.resend')}
				</Button>
				<Button variant="ghost" size="lg" class="w-full" onclick={() => (sentTo = null)}>
					{m('ForgotPasswordPage.otherAddress')}
				</Button>
			</div>
		</div>

		{#snippet footer()}
			<a class="font-medium text-link underline-offset-4 hover:underline" href="/sign-in">
				{m('ForgotPasswordPage.backToSignIn')}
			</a>
		{/snippet}
	</AuthCard>
{:else}
	<AuthCard title={m('ForgotPasswordPage.title')} description={m('ForgotPasswordPage.description')}>
		<form class="flex flex-col gap-4" novalidate onsubmit={submit}>
			{#if !connectivity.online}<InlineError message={m('ForgotPasswordPage.offline')} />{/if}
			<FormField id="email" label={m('ForgotPasswordPage.email')} error={message(errors.email)}>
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
				{cooldown.active
					? m('ForgotPasswordPage.resendIn', { s: cooldown.remaining })
					: m('ForgotPasswordPage.submit')}
			</Button>
		</form>

		{#snippet footer()}
			<a class="font-medium text-link underline-offset-4 hover:underline" href="/sign-in">
				{m('ForgotPasswordPage.backToSignIn')}
			</a>
		{/snippet}
	</AuthCard>
{/if}
