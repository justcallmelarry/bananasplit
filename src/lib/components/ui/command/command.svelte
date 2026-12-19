<script lang="ts">
	import { Command as CommandPrimitive } from 'bits-ui';
	import { cn } from '#lib/utils.js';

	export type CommandRootApi = CommandPrimitive.Root;

	let {
		api = $bindable(null),
		ref = $bindable(null),
		value = $bindable(''),
		// Mounting inside a popover that is not yet positioned, the initial scrollIntoView would
		// scroll the page itself (bananasplit#196).
		disableInitialScroll = true,
		class: className,
		...restProps
	}: CommandPrimitive.RootProps & {
		api?: CommandRootApi | null;
	} = $props();
</script>

<CommandPrimitive.Root
	bind:this={api}
	bind:value
	bind:ref
	{disableInitialScroll}
	data-slot="command"
	class={cn(
		'flex size-full flex-col overflow-hidden rounded-xl! bg-popover p-1 text-popover-foreground',
		className
	)}
	{...restProps}
/>
