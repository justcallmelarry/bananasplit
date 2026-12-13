<script lang="ts">
	import { page } from '$app/state';
	import PublicHeader from '#lib/components/app/public-header.svelte';
	import SetupNotice from '#lib/components/app/setup-notice.svelte';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();
</script>

<svelte:head>
	{#if page.url.pathname !== '/landing'}
		<meta name="robots" content="noindex" />
	{/if}
</svelte:head>

<PublicHeader />
<SetupNotice />
<main class="mx-auto max-w-4xl px-4 py-6">
	{@render children()}
</main>
