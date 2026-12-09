<script lang="ts">
	import { page } from '$app/state';
	import ErrorState from '#lib/components/app/error-state.svelte';
	import NotFound from '#lib/components/app/not-found.svelte';
	import PublicHeader from '#lib/components/app/public-header.svelte';
</script>

<PublicHeader />
<main class="mx-auto max-w-4xl px-4 py-8">
	{#if page.status === 404}
		<NotFound />
	{:else}
		<ErrorState error={page.error?.message} retry={() => location.reload()} />
	{/if}
</main>
