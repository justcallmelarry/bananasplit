<script lang="ts">
	import { MailCheck } from '@lucide/svelte';
	import { toast } from 'svelte-sonner';
	import { requestEmailChange } from '#lib/api/account.js';
	import { auth } from '#lib/auth.svelte.js';
	import { emailChangeSchema } from '#lib/auth-schemas.js';
	import FormField from '#lib/components/app/form-field.svelte';
	import OnlineOnly from '#lib/components/app/online-only.svelte';
	import SectionCard from '#lib/components/app/section-card.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import { Cooldown } from '#lib/cooldown.svelte.js';
	import { fieldErrors } from '#lib/form-errors.js';
	import { isNetworkError, isRateLimited, pbFieldCodes } from '#lib/pb-errors.js';

	const t = {
		title: 'Email',
		current: 'Your sign-in address is',
		newEmail: 'New email address',
		submit: 'Send confirmation link',
		offline: 'Changing your email needs a connection.',
		sent: (email: string) =>
			`We sent a link to ${email}. Your address changes when you open it, and you sign in with the new one from then on.`,
		resend: 'Send the link again',
		resendIn: (s: number) => `Send again in ${s}s`,
		otherAddress: 'Use a different address',
		network: "Couldn't reach the server. Check your connection and try again.",
		rateLimited: 'Too many emails sent. Wait a few minutes and try again.',
		failed: "Couldn't send the email. Try again.",
		errors: {
			emailRequired: 'Enter the new email address.',
			emailInvalid: 'Enter a valid email address, like name@example.com.',
			validation_invalid_new_email: 'Another account already uses this address.',
			validation_is_email: 'Enter a valid email address, like name@example.com.',
			sameAddress: 'This is already your address.'
		} as Record<string, string>
	};

	let values = $state({ newEmail: '' });
	let errors = $state<Record<string, string>>({});
	let submitting = $state(false);
	let sentTo = $state<string | null>(null);

	const cooldown = $derived(
		new Cooldown(`email-change:${(sentTo ?? values.newEmail).trim().toLowerCase()}`)
	);
	$effect(() => () => cooldown.stop());

	async function send(email: string) {
		submitting = true;
		try {
			await requestEmailChange(email);
			cooldown.start();
			sentTo = email;
		} catch (err) {
			const code = pbFieldCodes(err).newEmail;
			if (code) errors = { newEmail: code };
			else if (isNetworkError(err)) toast.error(t.network);
			else if (isRateLimited(err)) toast.error(t.rateLimited);
			else toast.error(t.failed);
		} finally {
			submitting = false;
		}
	}

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const parsed = emailChangeSchema.safeParse(values);
		if (!parsed.success) {
			errors = fieldErrors(parsed.error).newEmail
				? { newEmail: fieldErrors(parsed.error).newEmail }
				: {};
			return;
		}
		if (parsed.data.newEmail.toLowerCase() === (auth.user?.email ?? '').toLowerCase()) {
			errors = { newEmail: 'sameAddress' };
			return;
		}
		errors = {};
		await send(parsed.data.newEmail);
	}
</script>

<SectionCard title={t.title}>
	<p class="mb-4 text-sm text-muted-foreground">
		{t.current}
		<span class="font-medium text-foreground" data-testid="account-email">{auth.user?.email}</span>.
	</p>
	{#if sentTo}
		<div class="flex flex-col gap-3" data-testid="email-change-sent">
			<p class="flex items-start gap-2">
				<MailCheck class="mt-0.5 size-5 shrink-0 text-success" aria-hidden="true" />
				<span>{t.sent(sentTo)}</span>
			</p>
			<div class="flex flex-wrap gap-2">
				<OnlineOnly reason={t.offline}>
					{#snippet children({ disabled })}
						<Button
							variant="outline"
							onclick={() => send(sentTo ?? '')}
							disabled={submitting || cooldown.active || disabled}
						>
							{#if submitting}<Spinner />{/if}
							{cooldown.active ? t.resendIn(cooldown.remaining) : t.resend}
						</Button>
					{/snippet}
				</OnlineOnly>
				<Button variant="ghost" onclick={() => (sentTo = null)}>{t.otherAddress}</Button>
			</div>
		</div>
	{:else}
		<form class="flex flex-col gap-4" novalidate onsubmit={submit}>
			<FormField id="new-email" label={t.newEmail} error={t.errors[errors.newEmail] ?? ''}>
				{#snippet children({ id, invalid, describedBy })}
					<Input
						{id}
						type="email"
						bind:value={values.newEmail}
						autocomplete="email"
						class="sm:max-w-80"
						aria-invalid={invalid}
						aria-describedby={describedBy}
					/>
				{/snippet}
			</FormField>
			<div>
				<OnlineOnly reason={t.offline} note>
					{#snippet children({ disabled })}
						<Button type="submit" disabled={submitting || disabled}>
							{#if submitting}<Spinner />{/if}
							{t.submit}
						</Button>
					{/snippet}
				</OnlineOnly>
			</div>
		</form>
	{/if}
</SectionCard>
