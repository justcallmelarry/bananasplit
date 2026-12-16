<script lang="ts">
	import { DOCUMENT_THUMB } from '#lib/documents/limits.js';
	import { m } from '#lib/i18n/index.svelte.js';
	import DocumentPreview from './document-preview.svelte';

	/** A document's tile in a list of them; `index` is its place (from 0), `onclick` opens it. */
	let {
		doc,
		index,
		onclick
	}: { doc: { id: string; file: string }; index: number; onclick: () => void } = $props();

	const label = $derived(m('ExpenseDocuments.open', { index: index + 1 }));
</script>

<button
	type="button"
	class="block size-20 overflow-hidden rounded-md border outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
	aria-label={label}
	{onclick}
>
	<DocumentPreview {doc} thumb={DOCUMENT_THUMB} alt={label} class="size-full object-cover" />
</button>
