<script lang="ts" module>
	export type Choice<V extends string> = {
		value: V;
		label: string;
		/** Shown after the label, muted unless chosen. */
		count?: number;
		testid?: string;
	};
</script>

<script lang="ts" generics="T extends string">
	import { RadioGroup } from 'bits-ui';
	import { cn } from '#lib/utils.js';

	/**
	 * Pick one of a few views or filters: chips in a labelled group, the chosen one lemon and
	 * `aria-pressed`. Every in-page choice of this kind uses it (docs/design.md, "Choice chips").
	 * With `radio` the chips are a radio group instead (arrow keys, `aria-checked`), for a value
	 * the user fills in on a form, such as the split mode.
	 */
	let {
		label,
		choices,
		value,
		onchange,
		radio = false,
		class: className,
		testid
	}: {
		label: string;
		choices: readonly Choice<T>[];
		value: T;
		onchange: (value: T) => void;
		radio?: boolean;
		class?: string;
		testid?: string;
	} = $props();

	const groupClass = $derived(cn('flex flex-wrap gap-1.5', className));
	const chip =
		'touch-target inline-flex items-center gap-1.5 rounded-sm border px-3 py-1.5 text-sm font-medium whitespace-nowrap outline-none focus-visible:ring-3 focus-visible:ring-ring/50';
</script>

{#snippet content(choice: Choice<string>, chosen: boolean)}
	{choice.label}
	{#if choice.count !== undefined}
		<span class={cn('tabular-nums', !chosen && 'text-muted-foreground')}>{choice.count}</span>
	{/if}
{/snippet}

{#if radio}
	<RadioGroup.Root
		{value}
		onValueChange={(next) => onchange(next as T)}
		aria-label={label}
		orientation="horizontal"
		class={groupClass}
		data-testid={testid}
	>
		{#each choices as choice (choice.value)}
			<RadioGroup.Item
				value={choice.value}
				data-testid={choice.testid}
				class={cn(
					chip,
					'data-checked:border-transparent data-checked:bg-primary data-checked:text-primary-foreground'
				)}
			>
				{@render content(choice, choice.value === value)}
			</RadioGroup.Item>
		{/each}
	</RadioGroup.Root>
{:else}
	<div role="group" aria-label={label} class={groupClass} data-testid={testid}>
		{#each choices as choice (choice.value)}
			<button
				type="button"
				aria-pressed={choice.value === value}
				data-testid={choice.testid}
				class={cn(
					chip,
					'aria-pressed:border-transparent aria-pressed:bg-primary aria-pressed:text-primary-foreground'
				)}
				onclick={() => onchange(choice.value)}
			>
				{@render content(choice, choice.value === value)}
			</button>
		{/each}
	</div>
{/if}
