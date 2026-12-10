<script lang="ts">
	import { Search, X } from '@lucide/svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';

	let { value = $bindable('') }: { value?: string } = $props();

	const t = {
		placeholder: 'Search expenses',
		label: 'Search expenses by title',
		clear: 'Clear search'
	};
</script>

<div class="relative flex-1">
	<Search
		class="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
		aria-hidden="true"
	/>
	<Input
		type="search"
		bind:value
		maxlength={200}
		placeholder={t.placeholder}
		aria-label={t.label}
		class="pl-9 [&::-webkit-search-cancel-button]:hidden"
	/>
	{#if value}
		<Button
			variant="ghost"
			size="icon"
			class="absolute top-1/2 right-1 size-7 -translate-y-1/2"
			aria-label={t.clear}
			onclick={() => (value = '')}
		>
			<X />
		</Button>
	{/if}
</div>
