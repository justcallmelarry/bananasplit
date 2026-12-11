<script lang="ts">
	import { linkify } from '#lib/linkify.js';
	import { cn } from '#lib/utils.js';

	/** User-written text with line breaks kept and web addresses linked; never rendered as HTML. */
	let { text, class: className }: { text: string; class?: string } = $props();

	const segments = $derived(linkify(text));
</script>

<p class={cn('[overflow-wrap:anywhere] whitespace-pre-wrap', className)} data-testid="linked-text">
	{#each segments as segment, index (index)}{#if segment.href}<a
				href={segment.href}
				target="_blank"
				rel="noopener noreferrer nofollow"
				class="text-link underline underline-offset-4"
			>
				{segment.text}
			</a>{:else}{segment.text}{/if}{/each}
</p>
