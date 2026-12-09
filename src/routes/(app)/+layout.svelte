<script lang="ts">
	import AuthGuard from '#lib/components/app/auth-guard.svelte';
	import Navbar from '#lib/components/app/navbar.svelte';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();
</script>

<AuthGuard>
	<Navbar />
	<main class="mx-auto max-w-4xl px-4 py-6">
		{@render children()}
	</main>
</AuthGuard>
