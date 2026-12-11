<script lang="ts">
	import { m } from '#lib/i18n/index.svelte.js';
	import { Search, X } from '@lucide/svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';

	let { value = $bindable('') }: { value?: string } = $props();
</script>

<div class="relative flex-1">
	<Search
		class="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
		aria-hidden="true"
	/>
	<Input
		type="search"
		bind:value
		maxlength={200}
		placeholder={m('ExpenseSearch.placeholder')}
		aria-label={m('ExpenseSearch.label')}
		class="ps-9 [&::-webkit-search-cancel-button]:hidden"
	/>
	{#if value}
		<Button
			variant="ghost"
			size="icon"
			class="absolute end-1 top-1/2 size-7 -translate-y-1/2"
			aria-label={m('ExpenseSearch.clear')}
			onclick={() => (value = '')}
		>
			<X />
		</Button>
	{/if}
</div>
