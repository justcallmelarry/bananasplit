<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { HTMLAttributes } from 'svelte/elements';
	import { ChevronDown } from '@lucide/svelte';
	import * as Collapsible from '#lib/components/ui/collapsible/index.js';
	import { cn } from '#lib/utils.js';

	/**
	 * The one box of the app (docs/design.md, "Boxes"). A titled section has its title in small
	 * caps above the card; `flush` drops the padding for a list of rows, `compact` makes a one-line
	 * notice, and `collapsible` turns the title into the toggle that shows the card.
	 */
	let {
		title,
		description,
		titleAddon,
		actions,
		children,
		flush = false,
		compact = false,
		tone = 'default',
		collapsible = false,
		open = $bindable(false),
		triggerProps,
		class: className,
		...rest
	}: {
		title?: string;
		description?: string | Snippet;
		/** Right after the title, such as an `<InfoHint>`; inside the toggle when collapsible. */
		titleAddon?: Snippet;
		/** At the end of the title row. */
		actions?: Snippet;
		children: Snippet;
		flush?: boolean;
		compact?: boolean;
		tone?: 'default' | 'warning';
		collapsible?: boolean;
		open?: boolean;
		/** Extra attributes for the collapsible's toggle, such as a `data-testid`. */
		triggerProps?: Record<string, unknown>;
		/** Applies to the card. */
		class?: string;
	} & Omit<HTMLAttributes<HTMLElement>, 'title' | 'class' | 'children'> = $props();

	const id = $props.id();
	const headingId = `${id}-title`;
</script>

{#snippet card()}
	<div
		class={cn(
			'rounded-xl border bg-card text-card-foreground',
			flush ? 'overflow-hidden' : compact ? 'px-4 py-2.5 text-sm' : 'p-4 sm:p-5',
			tone === 'warning' && 'border-warning/40 bg-warning/10',
			className
		)}
	>
		{@render children()}
	</div>
{/snippet}

{#snippet descriptionText()}
	{#if description}
		<p class="mb-2 px-1 text-sm text-muted-foreground">
			{#if typeof description === 'string'}{description}{:else}{@render description()}{/if}
		</p>
	{/if}
{/snippet}

{#if collapsible && title}
	<!-- Content stays mounted while folded, so a form inside keeps its state and effects. -->
	<Collapsible.Root bind:open>
		{#snippet child({ props })}
			<section aria-labelledby={headingId} {...props} {...rest}>
				<Collapsible.Trigger
					{...triggerProps}
					class="group/trigger touch-target mb-1.5 flex items-center gap-1 rounded-sm px-1 text-start text-xs font-semibold tracking-wide text-muted-foreground uppercase outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
				>
					<span id={headingId}>{title}</span>
					{@render titleAddon?.()}
					<ChevronDown
						class="size-4 transition-transform group-data-[state=open]/trigger:rotate-180"
						aria-hidden="true"
					/>
				</Collapsible.Trigger>
				<Collapsible.Content forceMount class="data-[state=closed]:hidden">
					{@render descriptionText()}
					{@render card()}
				</Collapsible.Content>
			</section>
		{/snippet}
	</Collapsible.Root>
{:else if title}
	<section aria-labelledby={headingId} {...rest}>
		<div class="mb-1.5 flex min-h-5 items-center gap-1 px-1">
			<h2
				id={headingId}
				class="text-xs font-semibold tracking-wide text-muted-foreground uppercase"
			>
				{title}
			</h2>
			{@render titleAddon?.()}
			{#if actions}<div class="ms-auto">{@render actions()}</div>{/if}
		</div>
		{@render descriptionText()}
		{@render card()}
	</section>
{:else}
	<div {...rest}>
		{@render descriptionText()}
		{@render card()}
	</div>
{/if}
