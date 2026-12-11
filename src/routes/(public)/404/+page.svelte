<script lang="ts">
	import { m } from '#lib/i18n/index.svelte.js';
	import NotFound from '#lib/components/app/not-found.svelte';
</script>

<svelte:head><title>{m('PageTitle.notFound')}</title></svelte:head>

<NotFound />
