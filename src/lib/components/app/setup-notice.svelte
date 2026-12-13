<script lang="ts">
	import { TriangleAlert } from '@lucide/svelte';
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { Alert, AlertDescription, AlertTitle } from '#lib/components/ui/alert/index.js';
	import { config } from '#lib/config.svelte.js';
	import { m } from '#lib/i18n/index.svelte.js';

	// The prerendered landing page cannot know, and hydration must match the HTML it was given.
	let mounted = $state(false);
	onMount(() => (mounted = true));

	const shown = $derived(
		mounted && config.current.setupPending && ['/landing', '/sign-in'].includes(page.url.pathname)
	);
</script>

{#if shown}
	<div class="mx-auto max-w-4xl px-4 py-4" data-testid="setup-notice">
		<Alert
			class="border-destructive bg-destructive px-5 py-5 text-destructive-foreground shadow-md has-[>svg]:gap-x-4 *:data-[slot=alert-description]:text-base *:data-[slot=alert-description]:text-destructive-foreground *:[svg]:size-8! *:[svg]:translate-y-0"
		>
			<TriangleAlert />
			<AlertTitle class="text-xl font-bold">{m('SetupNotice.title')}</AlertTitle>
			<AlertDescription>{m('SetupNotice.description')}</AlertDescription>
		</Alert>
	</div>
{/if}
