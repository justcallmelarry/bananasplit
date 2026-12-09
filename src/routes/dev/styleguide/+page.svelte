<script lang="ts">
	// `import.meta.env.DEV` is false in production builds, so the import and the style guide chunk
	// are dropped from the bundle.
	const styleguide = import.meta.env.DEV ? import('./styleguide.svelte') : null;
</script>

<svelte:head><title>Style guide · bananasplit</title></svelte:head>

{#if styleguide}
	{#await styleguide then { default: Styleguide }}
		<Styleguide />
	{/await}
{/if}
