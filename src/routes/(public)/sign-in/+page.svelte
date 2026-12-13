<script lang="ts">
	import { m, mTry } from '#lib/i18n/index.svelte.js';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { toast } from 'svelte-sonner';
	import { restoreAccount } from '#lib/api/account.js';
	import { auth } from '#lib/auth.svelte.js';
	import { signInSchema } from '#lib/auth-schemas.js';
	import { fieldErrors } from '#lib/form-errors.js';
	import AuthCard from '#lib/components/app/auth-card.svelte';
	import FormField from '#lib/components/app/form-field.svelte';
	import InlineError from '#lib/components/app/inline-error.svelte';
	import { connectivity } from '#lib/connectivity/connectivity.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import {
		emailFromNext,
		rememberNext,
		safeNext,
		urlWith,
		verifyEmailUrl
	} from '#lib/navigation.js';
	import { formatDateOnly } from '#lib/format.js';
	import { formatPrefs } from '#lib/format-prefs.svelte.js';
	import { deletionDay } from '#lib/groups/deletion.js';
	import {
		isBadRequest,
		isNetworkError,
		isRateLimited,
		scheduledDeletionDate
	} from '#lib/pb-errors.js';

	const next = $derived(page.url.searchParams.get('next'));

	let values = $state({ email: emailFromNext(page.url.searchParams.get('next')), password: '' });
	let errors = $state<Record<string, string>>({});
	let formError = $state('');
	let submitting = $state(false);
	let scheduledFor = $state<string | null>(null);
	// Not reactive: the effect below must not re-run (and navigate twice) when a submit ends.
	let signingIn = false;

	function proceed() {
		if (auth.verified) {
			goto(safeNext(next), { replace: true });
		} else {
			// The verification link can't carry `next`; confirming on this device picks it up.
			rememberNext(next);
			goto(verifyEmailUrl(auth.user?.email, next), { replace: true });
		}
	}

	// Already signed in (another tab, or the back button): nothing to do here.
	$effect(() => {
		if (auth.hasSession && !signingIn) proceed();
	});

	const message = (key: string | undefined) =>
		key ? (mTry(`SignInPage.errors.${key}`) ?? '') : '';

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		formError = '';
		scheduledFor = null;
		const parsed = signInSchema.safeParse(values);
		if (!parsed.success) {
			errors = fieldErrors(parsed.error);
			return;
		}
		errors = {};
		submitting = true;
		signingIn = true;
		try {
			await auth.signIn(parsed.data.email, parsed.data.password);
			proceed();
		} catch (err) {
			signingIn = false;
			const scheduled = scheduledDeletionDate(err);
			if (scheduled) scheduledFor = scheduled;
			else if (isNetworkError(err)) toast.error(m('SignInPage.network'));
			else if (isRateLimited(err)) toast.error(m('SignInPage.rateLimited'));
			else if (isBadRequest(err)) {
				formError = m('SignInPage.invalidCredentials');
				values.password = '';
			} else toast.error(m('SignInPage.failed'));
		} finally {
			submitting = false;
		}
	}

	async function restore() {
		submitting = true;
		signingIn = true;
		try {
			await restoreAccount({ email: values.email.trim(), password: values.password });
			scheduledFor = null;
			await auth.signIn(values.email.trim(), values.password);
			toast.success(m('SignInPage.restored'));
			proceed();
		} catch (err) {
			signingIn = false;
			if (isNetworkError(err)) toast.error(m('SignInPage.network'));
			else if (isRateLimited(err)) toast.error(m('SignInPage.rateLimited'));
			else toast.error(m('SignInPage.restoreFailed'));
		} finally {
			submitting = false;
		}
	}
</script>

<svelte:head><title>{m('PageTitle.signIn')}</title></svelte:head>

<AuthCard title={m('SignInPage.title')} description={m('SignInPage.description')}>
	<form class="flex flex-col gap-4" novalidate onsubmit={submit}>
		{#if !connectivity.online}<InlineError message={m('SignInPage.offline')} />{/if}
		{#if formError}<InlineError message={formError} />{/if}
		{#if scheduledFor}
			<div class="flex flex-col gap-3" data-testid="scheduled-account">
				<InlineError
					message={m('SignInPage.scheduled', {
						date: formatDateOnly(deletionDay(scheduledFor), formatPrefs.formatLocale ?? 'en', {
							dateStyle: 'medium'
						})
					})}
				/>
				<Button
					type="button"
					variant="outline"
					disabled={submitting || !connectivity.online}
					onclick={restore}
				>
					{m('SignInPage.restore')}
				</Button>
			</div>
		{/if}
		<FormField id="email" label={m('SignInPage.email')} error={message(errors.email)}>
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
		<FormField id="password" label={m('SignInPage.password')} error={message(errors.password)}>
			{#snippet children({ id, invalid, describedBy })}
				<Input
					{id}
					type="password"
					bind:value={values.password}
					autocomplete="current-password"
					aria-invalid={invalid}
					aria-describedby={describedBy}
				/>
			{/snippet}
		</FormField>
		<a
			class="-mt-1 self-end text-sm font-medium text-link underline-offset-4 hover:underline"
			href={urlWith('/forgot-password', { email: values.email.trim() })}
		>
			{m('SignInPage.forgot')}
		</a>
		<Button type="submit" size="lg" class="w-full" disabled={submitting || !connectivity.online}>
			{#if submitting}<Spinner />{/if}
			{m('SignInPage.submit')}
		</Button>
	</form>

	{#snippet footer()}
		{m('SignInPage.noAccount')}
		<a
			class="font-medium text-link underline-offset-4 hover:underline"
			href={urlWith('/register', { next })}
		>
			{m('SignInPage.register')}
		</a>
	{/snippet}
</AuthCard>
