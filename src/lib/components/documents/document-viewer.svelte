<script lang="ts">
	import { ChevronLeft, ChevronRight } from '@lucide/svelte';
	import { toast } from 'svelte-sonner';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { swipeStep } from '#lib/documents/swipe.js';
	import { m } from '#lib/i18n/index.svelte.js';
	import { openDocument } from '#lib/documents/open-document.js';
	import DocumentPreview from './document-preview.svelte';

	/** The documents of an expense at full size, one at a time. */
	let {
		open = $bindable(false),
		documents,
		index = $bindable(0)
	}: {
		open?: boolean;
		documents: readonly { id: string; file: string }[];
		index?: number;
	} = $props();

	const current = $derived(documents[index]);
	const label = $derived(
		m('ExpenseDocuments.viewer.title', { index: index + 1, total: documents.length })
	);

	function step(by: number) {
		index = Math.min(documents.length - 1, Math.max(0, index + by));
	}

	let start: { x: number; y: number } | null = null;

	function swipeEnd(event: PointerEvent) {
		if (!start) return;
		const by = swipeStep(event.clientX - start.x, event.clientY - start.y, document.dir === 'rtl');
		start = null;
		if (by !== 0) step(by);
	}

	async function openPdf(doc: { id: string; file: string }) {
		if (!(await openDocument(doc))) toast.error(m('ExpenseDocuments.openFailed'));
	}

	function onkeydown(event: KeyboardEvent) {
		if (event.key === 'ArrowLeft') step(document.dir === 'rtl' ? 1 : -1);
		else if (event.key === 'ArrowRight') step(document.dir === 'rtl' ? -1 : 1);
		else return;
		event.preventDefault();
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-3xl" data-testid="document-viewer" {onkeydown}>
		<Dialog.Header>
			<Dialog.Title>{label}</Dialog.Title>
			<Dialog.Description class="sr-only">{m('ExpenseDocuments.list')}</Dialog.Description>
		</Dialog.Header>
		{#if current}
			<div class="flex items-center gap-2">
				<Button
					type="button"
					variant="outline"
					size="icon-sm"
					class="shrink-0"
					disabled={index === 0}
					aria-label={m('ExpenseDocuments.viewer.previous')}
					onclick={() => step(-1)}
				>
					<ChevronLeft class="rtl:rotate-180" aria-hidden="true" />
				</Button>
				<!-- Swiping is a shortcut; the buttons and arrow keys do the same for everyone else. -->
				<!-- svelte-ignore a11y_no_static_element_interactions -->
				<div
					class="flex min-h-[40vh] min-w-0 flex-1 touch-pan-y items-center justify-center"
					data-testid="document-swipe"
					onpointerdown={(event) => (start = { x: event.clientX, y: event.clientY })}
					onpointerup={swipeEnd}
					onpointercancel={() => (start = null)}
				>
					<DocumentPreview
						doc={current}
						alt={label}
						class="max-h-[70vh] max-w-full rounded-md object-contain"
						onOpen={() => openPdf(current)}
					/>
				</div>
				<Button
					type="button"
					variant="outline"
					size="icon-sm"
					class="shrink-0"
					disabled={index === documents.length - 1}
					aria-label={m('ExpenseDocuments.viewer.next')}
					onclick={() => step(1)}
				>
					<ChevronRight class="rtl:rotate-180" aria-hidden="true" />
				</Button>
			</div>
		{/if}
	</Dialog.Content>
</Dialog.Root>
