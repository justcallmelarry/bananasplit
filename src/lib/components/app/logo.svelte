<script lang="ts">
	import { cn } from '#lib/utils.js';
	import BananaMark from './banana-mark.svelte';

	let { href = '/', class: className }: { href?: string; class?: string } = $props();
</script>

<a {href} class={cn('flex shrink-0 items-center gap-0.5 rounded-md', className)}>
	<BananaMark class="size-8" />
	<span class="text-lg font-semibold tracking-tight">
		banana<span class="text-muted-foreground">split</span>
	</span>
</a>
