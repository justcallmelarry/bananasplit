<script lang="ts">
	import { m } from '#lib/i18n/index.svelte.js';
	import { page } from '$app/state';
	import { CircleCheck, CircleX } from '@lucide/svelte';
	import { toast } from 'svelte-sonner';
	import { restoreAccount } from '#lib/api/account.js';
	import AuthCard from '#lib/components/app/auth-card.svelte';
	import InlineError from '#lib/components/app/inline-error.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import { connectivity } from '#lib/connectivity/connectivity.svelte.js';
	import { isNetworkError, isRateLimited, pbFieldCodes } from '#lib/pb-errors.js';

	let submitting = $state(false);
	let view = $state<'form' | 'done' | 'invalid' | 'expired'>('form');

	async function submit() {
		submitting = true;
		try {
			await restoreAccount({ token: page.params.token ?? '' });
			view = 'done';
		} catch (err) {
			const codes = pbFieldCodes(err);
			if (isNetworkError(err)) toast.error(m('RestoreAccountPage.network'));
			else if (isRateLimited(err)) toast.error(m('RestoreAccountPage.rateLimited'));
			else if (codes.account === 'expired') view = 'expired';
			else if (codes.token) view = 'invalid';
			else toast.error(m('RestoreAccountPage.failed'));
		} finally {
			submitting = false;
		}
	}
</script>

<svelte:head><title>{m('PageTitle.restoreAccount')}</title></svelte:head>

{#if view === 'done'}
	<AuthCard title={m('RestoreAccountPage.doneTitle')} description={m('RestoreAccountPage.done')}>
		<div class="flex flex-col items-center gap-4">
			<CircleCheck class="size-10 text-success" aria-hidden="true" />
			<Button size="lg" class="w-full" href="/sign-in">{m('RestoreAccountPage.signIn')}</Button>
		</div>
	</AuthCard>
{:else if view === 'invalid'}
	<AuthCard
		title={m('RestoreAccountPage.invalidTitle')}
		description={m('RestoreAccountPage.invalid')}
	>
		<div class="flex flex-col items-center gap-4">
			<CircleX class="size-10 text-destructive" aria-hidden="true" />
			<Button size="lg" class="w-full" href="/sign-in">{m('RestoreAccountPage.signIn')}</Button>
		</div>
	</AuthCard>
{:else if view === 'expired'}
	<AuthCard
		title={m('RestoreAccountPage.expiredTitle')}
		description={m('RestoreAccountPage.expired')}
	>
		<div class="flex flex-col items-center gap-4">
			<CircleX class="size-10 text-destructive" aria-hidden="true" />
			<Button size="lg" class="w-full" href="/register">{m('RestoreAccountPage.register')}</Button>
		</div>
	</AuthCard>
{:else}
	<AuthCard title={m('RestoreAccountPage.title')} description={m('RestoreAccountPage.description')}>
		<div class="flex flex-col gap-4">
			{#if !connectivity.online}<InlineError message={m('RestoreAccountPage.offline')} />{/if}
			<Button
				size="lg"
				class="w-full"
				disabled={submitting || !connectivity.online}
				onclick={submit}
			>
				{#if submitting}<Spinner />{/if}
				{m('RestoreAccountPage.submit')}
			</Button>
		</div>
	</AuthCard>
{/if}
