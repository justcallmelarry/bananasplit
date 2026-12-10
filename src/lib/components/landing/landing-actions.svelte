<script lang="ts">
	import { onMount } from 'svelte';
	import { auth } from '#lib/auth.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { landing } from '#lib/landing/content.js';

	let { size = 'lg' }: { size?: 'default' | 'lg' } = $props();

	// The prerendered page is the signed-out one. Reading the stored session only after mount keeps
	// the first client render identical to it, so hydration never mismatches.
	let mounted = $state(false);
	onMount(() => (mounted = true));

	const signedIn = $derived(mounted && auth.hasSession);
</script>

<div class="flex flex-wrap gap-3">
	{#if signedIn}
		<Button {size} href="/groups">{landing.actions.openGroups}</Button>
	{:else}
		<Button {size} href="/register">{landing.actions.createAccount}</Button>
		<Button {size} variant="outline" href="/sign-in">{landing.actions.signIn}</Button>
	{/if}
</div>
