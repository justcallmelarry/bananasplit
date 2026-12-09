<script lang="ts">
	import type { Snippet } from 'svelte';
	import * as Field from '#lib/components/ui/field/index.js';

	/**
	 * Label, control, help text and error in one place. The control gets `id` and should set
	 * `aria-invalid` and `aria-describedby` from the snippet arguments.
	 */
	let {
		id,
		label,
		description,
		error,
		children
	}: {
		id: string;
		label: string;
		description?: string;
		error?: string;
		children: Snippet<[{ id: string; invalid: boolean; describedBy: string | undefined }]>;
	} = $props();

	const describedBy = $derived(
		[description && `${id}-description`, error && `${id}-error`].filter(Boolean).join(' ') ||
			undefined
	);
</script>

<Field.Field data-invalid={error ? true : undefined}>
	<Field.FieldLabel for={id}>{label}</Field.FieldLabel>
	{@render children({ id, invalid: !!error, describedBy })}
	{#if description}
		<Field.FieldDescription id="{id}-description">{description}</Field.FieldDescription>
	{/if}
	{#if error}
		<Field.FieldError id="{id}-error">{error}</Field.FieldError>
	{/if}
</Field.Field>
