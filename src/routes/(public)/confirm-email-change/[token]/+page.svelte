<script lang="ts">
	import { m } from '#lib/i18n/index.svelte.js';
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
			fieldError = m('ConfirmEmailChangePage.required');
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
			if (isNetworkError(err)) toast.error(m('ConfirmEmailChangePage.network'));
			else if (isRateLimited(err)) toast.error(m('ConfirmEmailChangePage.rateLimited'));
			else if (codes.password) {
				fieldError = m('ConfirmEmailChangePage.wrong');
				password = '';
			} else if (codes.token) view = 'invalid';
			else toast.error(m('ConfirmEmailChangePage.failed'));
		} finally {
			submitting = false;
		}
	}
</script>

<svelte:head><title>{m('PageTitle.confirmNewEmail')}</title></svelte:head>

{#if view === 'done'}
	<AuthCard
		title={m('ConfirmEmailChangePage.doneTitle')}
		description={keptSession
			? m('ConfirmEmailChangePage.doneSignedIn', { email: claims.newEmail ?? '' })
			: m('ConfirmEmailChangePage.doneSignedOut')}
	>
		<div class="flex flex-col items-center gap-4">
			<CircleCheck class="size-10 text-success" aria-hidden="true" />
			{#if keptSession}
				<Button size="lg" class="w-full" href="/account">
					{m('ConfirmEmailChangePage.account')}
				</Button>
			{:else}
				<Button size="lg" class="w-full" href="/sign-in">
					{m('ConfirmEmailChangePage.signIn')}
				</Button>
			{/if}
		</div>
	</AuthCard>
{:else if view === 'invalid' || !claims.newEmail}
	<AuthCard
		title={m('ConfirmEmailChangePage.invalidTitle')}
		description={m('ConfirmEmailChangePage.invalid')}
	>
		<div class="flex flex-col items-center gap-4">
			<CircleX class="size-10 text-destructive" aria-hidden="true" />
			<Button size="lg" class="w-full" href="/account">
				{m('ConfirmEmailChangePage.account')}
			</Button>
		</div>
	</AuthCard>
{:else}
	<AuthCard
		title={m('ConfirmEmailChangePage.title')}
		description={m('ConfirmEmailChangePage.description', { email: claims.newEmail })}
	>
		<form class="flex flex-col gap-4" novalidate onsubmit={submit}>
			{#if !connectivity.online}<InlineError message={m('ConfirmEmailChangePage.offline')} />{/if}
			<FormField id="password" label={m('ConfirmEmailChangePage.password')} error={fieldError}>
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
				{m('ConfirmEmailChangePage.submit')}
			</Button>
		</form>
	</AuthCard>
{/if}
