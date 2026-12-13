<script lang="ts">
	import { m } from '#lib/i18n/index.svelte.js';
	import { goto } from '$app/navigation';
	import { onMount } from 'svelte';
	import { auth } from '#lib/auth.svelte.js';
	import { config } from '#lib/config.svelte.js';
	import { detachPush } from '#lib/push/client.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';

	// Cleared on mount rather than in a load function: by now the (app) guard is gone, so it can't
	// treat the sign-out as an expired session and send the user to /sign-in?next=….
	onMount(async () => {
		if (config.current.pushPublicKey) await detachPush();
		auth.signOut();
		goto('/sign-in', { replace: true });
	});
</script>

<svelte:head><title>{m('PageTitle.signingOut')}</title></svelte:head>

<div class="flex min-h-[50vh] items-center justify-center">
	<Spinner class="size-6" />
</div>
