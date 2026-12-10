<script lang="ts">
	import type { Snippet } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { auth } from '#lib/auth.svelte.js';
	import { signInUrl, verifyEmailUrl } from '#lib/navigation.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';

	let { children }: { children: Snippet } = $props();

	const allowed = $derived(auth.hasSession && auth.verified);

	const here = $derived(page.url.pathname + page.url.search);

	function redirectToSignIn() {
		goto(signInUrl(here), { replace: true });
	}

	// Signed in but unverified: wait on /verify-email, keeping where the user was heading.
	$effect(() => {
		if (allowed) return;
		if (auth.hasSession) goto(verifyEmailUrl(auth.user?.email, here), { replace: true });
		else redirectToSignIn();
	});

	// The stored session renders immediately so the app works offline; the refresh only signs the
	// user out when the server rejects the session.
	$effect(() => {
		auth.refresh().then((result) => {
			if (result === 'signed-out') redirectToSignIn();
		});
	});
</script>

{#if allowed}
	{@render children()}
{:else}
	<div class="flex min-h-[50vh] items-center justify-center">
		<Spinner class="size-6" />
	</div>
{/if}
