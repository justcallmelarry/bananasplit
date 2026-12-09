<script lang="ts">
	import PublicHeader from '#lib/components/app/public-header.svelte';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();
</script>

<PublicHeader />
<main class="mx-auto max-w-4xl px-4 py-6">
	{@render children()}
</main>
