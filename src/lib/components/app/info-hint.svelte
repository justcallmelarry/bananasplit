<script lang="ts">
	import { Info } from '@lucide/svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Popover from '#lib/components/ui/popover/index.js';

	/**
	 * A small "i" next to a label with a note behind it: opens on hover with a mouse and on tap or
	 * Enter elsewhere, since a tooltip alone never opens on a phone.
	 */
	let { label, text }: { label: string; text: string } = $props();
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
	<Popover.Content class="w-72 gap-0 leading-relaxed">{text}</Popover.Content>
</Popover.Root>
