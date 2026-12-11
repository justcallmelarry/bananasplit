<script lang="ts">
	import { m, mTry } from '#lib/i18n/index.svelte.js';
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
			else if (isNetworkError(err)) toast.error(m('EmailSection.network'));
			else if (isRateLimited(err)) toast.error(m('EmailSection.rateLimited'));
			else toast.error(m('EmailSection.failed'));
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

<SectionCard title={m('EmailSection.title')}>
	<p class="mb-4 text-sm text-muted-foreground">
		{m('EmailSection.current')}
		<span class="font-medium text-foreground" data-testid="account-email">{auth.user?.email}</span>.
	</p>
	{#if sentTo}
		<div class="flex flex-col gap-3" data-testid="email-change-sent">
			<p class="flex items-start gap-2">
				<MailCheck class="mt-0.5 size-5 shrink-0 text-success" aria-hidden="true" />
				<span>{m('EmailSection.sent', { email: sentTo })}</span>
			</p>
			<div class="flex flex-wrap gap-2">
				<OnlineOnly reason={m('EmailSection.offline')}>
					{#snippet children({ disabled })}
						<Button
							variant="outline"
							onclick={() => send(sentTo ?? '')}
							disabled={submitting || cooldown.active || disabled}
						>
							{#if submitting}<Spinner />{/if}
							{cooldown.active
								? m('EmailSection.resendIn', { s: cooldown.remaining })
								: m('EmailSection.resend')}
						</Button>
					{/snippet}
				</OnlineOnly>
				<Button variant="ghost" onclick={() => (sentTo = null)}>
					{m('EmailSection.otherAddress')}
				</Button>
			</div>
		</div>
	{:else}
		<form class="flex flex-col gap-4" novalidate onsubmit={submit}>
			<FormField
				id="new-email"
				label={m('EmailSection.newEmail')}
				error={mTry(`EmailSection.errors.${errors.newEmail}`) ?? ''}
			>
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
				<OnlineOnly reason={m('EmailSection.offline')} note>
					{#snippet children({ disabled })}
						<Button type="submit" disabled={submitting || disabled}>
							{#if submitting}<Spinner />{/if}
							{m('EmailSection.submit')}
						</Button>
					{/snippet}
				</OnlineOnly>
			</div>
		</form>
	{/if}
</SectionCard>
