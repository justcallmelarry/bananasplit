<script lang="ts">
	import { CircleAlert } from '@lucide/svelte';
	import { cn } from '#lib/utils.js';

	/** A short error next to the thing that failed (form submit, a section that did not load). */
	let { message, class: className }: { message: string; class?: string } = $props();
</script>

<p role="alert" class={cn('flex items-start gap-2 text-sm text-destructive', className)}>
	<CircleAlert class="mt-0.5 size-4 shrink-0" />
	<span>{message}</span>
</p>
