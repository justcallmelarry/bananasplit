<script lang="ts">
	import { goto } from '$app/navigation';
	import { onMount } from 'svelte';
	import { auth } from '#lib/auth.svelte.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';

	// Cleared on mount rather than in a load function: by now the (app) guard is gone, so it can't
	// treat the sign-out as an expired session and send the user to /sign-in?next=….
	onMount(() => {
		auth.signOut();
		goto('/sign-in', { replace: true });
	});
</script>

<svelte:head><title>Signing out · bananasplit</title></svelte:head>

<div class="flex min-h-[50vh] items-center justify-center">
	<Spinner class="size-6" />
</div>
