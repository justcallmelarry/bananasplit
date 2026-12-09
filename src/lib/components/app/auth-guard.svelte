<script lang="ts">
	import type { Snippet } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { auth } from '#lib/auth.svelte.js';
	import { signInUrl } from '#lib/navigation.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';

	let { children }: { children: Snippet } = $props();

	const allowed = $derived(auth.hasSession && auth.verified);

	function redirectToSignIn() {
		goto(signInUrl(page.url.pathname + page.url.search), { replaceState: true });
	}

	$effect(() => {
		if (!allowed) redirectToSignIn();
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
