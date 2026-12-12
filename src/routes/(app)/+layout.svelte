<script lang="ts">
	import AuthGuard from '#lib/components/app/auth-guard.svelte';
	import ConnectivityStatus from '#lib/components/app/connectivity-status.svelte';
	import Navbar from '#lib/components/app/navbar.svelte';
	import ReauthDialog from '#lib/components/app/reauth-dialog.svelte';
	import SessionBanner from '#lib/components/app/session-banner.svelte';
	import StorageBanner from '#lib/components/app/storage-banner.svelte';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();
</script>

<svelte:head><meta name="robots" content="noindex" /></svelte:head>

<AuthGuard>
	<Navbar>
		{#snippet status()}<ConnectivityStatus />{/snippet}
	</Navbar>
	<SessionBanner />
	<StorageBanner />
	<ReauthDialog />
	<main class="mx-auto max-w-4xl px-4 pt-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
		{@render children()}
	</main>
</AuthGuard>
