<script lang="ts">
	import { onMount, type Snippet } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { toast } from 'svelte-sonner';
	import { auth, type RefreshResult } from '#lib/auth.svelte.js';
	import { signInUrl, verifyEmailUrl } from '#lib/navigation.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';

	let { children }: { children: Snippet } = $props();

	const t = {
		expired: 'Your session has expired. Sign in again to continue.'
	};

	const allowed = $derived(auth.hasSession && auth.verified);

	const here = $derived(page.url.pathname + page.url.search);

	// No session (never signed in, or signed out in another tab): straight to sign-in. Signed in but
	// unverified: wait on /verify-email. Both keep where the user was heading.
	$effect(() => {
		if (allowed) return;
		if (auth.hasSession) goto(verifyEmailUrl(auth.user?.email, here), { replace: true });
		else goto(signInUrl(here), { replace: true });
	});

	// Only a server rejection ends a session; offline keeps it. The refresh clears the store, and
	// the effect above then redirects.
	async function check(refresh: () => Promise<RefreshResult>) {
		if (!auth.hasSession) return;
		if ((await refresh()) === 'signed-out') toast.info(t.expired, { id: 'session-expired' });
	}

	// The stored session renders immediately so the app works offline; it is checked with the
	// server on start and again when the tab comes back after a while.
	onMount(() => {
		check(() => auth.refresh());
		const onVisible = () => {
			if (document.visibilityState === 'visible') check(() => auth.refreshIfStale());
		};
		document.addEventListener('visibilitychange', onVisible);
		return () => document.removeEventListener('visibilitychange', onVisible);
	});
</script>

{#if allowed}
	{@render children()}
{:else}
	<div class="flex min-h-[50vh] items-center justify-center">
		<Spinner class="size-6" />
	</div>
{/if}
