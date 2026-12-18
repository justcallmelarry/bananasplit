<script lang="ts">
	import { Info } from '@lucide/svelte';
	import type { Snippet } from 'svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Popover from '#lib/components/ui/popover/index.js';

	/**
	 * A small "i" next to a label with a note behind it: opens on hover with a mouse and on tap or
	 * Enter elsewhere, since a tooltip alone never opens on a phone. `children` replaces `text` for
	 * a note of several paragraphs.
	 */
	let {
		label,
		text = '',
		children
	}: { label: string; text?: string; children?: Snippet } = $props();
</script>

<Popover.Root>
	<Popover.Trigger openOnHover openDelay={200}>
		{#snippet child({ props })}
			<Button
				{...props}
				variant="ghost"
				size="icon-xs"
				class="touch-target text-muted-foreground"
				aria-label={label}
			>
				<Info />
			</Button>
		{/snippet}
	</Popover.Trigger>
	<Popover.Content class="w-72 gap-2 leading-relaxed">
		{#if children}{@render children()}{:else}{text}{/if}
	</Popover.Content>
</Popover.Root>
