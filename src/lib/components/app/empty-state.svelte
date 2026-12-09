<script lang="ts">
	import type { Component, Snippet } from 'svelte';
	import * as Empty from '#lib/components/ui/empty/index.js';

	let {
		title,
		description,
		icon: Icon,
		children
	}: { title: string; description?: string; icon?: Component; children?: Snippet } = $props();
</script>

<Empty.Empty>
	<Empty.EmptyHeader>
		{#if Icon}
			<Empty.EmptyMedia variant="icon"><Icon /></Empty.EmptyMedia>
		{/if}
		<Empty.EmptyTitle>{title}</Empty.EmptyTitle>
		{#if description}
			<Empty.EmptyDescription>{description}</Empty.EmptyDescription>
		{/if}
	</Empty.EmptyHeader>
	{#if children}
		<Empty.EmptyContent>{@render children()}</Empty.EmptyContent>
	{/if}
</Empty.Empty>
