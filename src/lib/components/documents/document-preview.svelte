<script lang="ts">
	import { ExternalLink, FileText } from '@lucide/svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { m } from '#lib/i18n/index.svelte.js';
	import { isPdfFileName, uploadedName } from '#lib/documents/kind.js';
	import { DOCUMENT_PDF_TYPE } from '#lib/documents/limits.js';
	import { repo } from '#lib/repo/index.js';
	import { cn } from '#lib/utils.js';
	import DocumentImage from './document-image.svelte';

	/**
	 * A document as a picture, or as a file tile with its name when it is a PDF (bananasplit#142).
	 * A stored file tells by its name; one still waiting on this device by the type it was kept
	 * with.
	 */
	let {
		doc,
		thumb,
		alt,
		class: className,
		onOpen
	}: {
		doc: { id: string; file: string };
		thumb?: string;
		alt: string;
		class?: string;
		/** Offers an Open button on a PDF, for the viewer. */
		onOpen?: () => void;
	} = $props();

	let pending = $state<{ id: string; name: string; pdf: boolean } | null>(null);
	const waiting = $derived(!doc.file && pending?.id !== doc.id);

	$effect(() => {
		const id = doc.id;
		if (doc.file) return;
		let live = true;
		const store = repo.pendingDocuments;
		if (!store) {
			pending = { id, name: '', pdf: false };
			return;
		}
		void store.info(id).then((info) => {
			if (live) {
				pending = { id, name: info?.name ?? '', pdf: info?.type === DOCUMENT_PDF_TYPE };
			}
		});
		return () => {
			live = false;
		};
	});

	const pdfName = $derived(
		doc.file
			? isPdfFileName(doc.file)
				? uploadedName(doc.file)
				: null
			: pending?.id === doc.id && pending.pdf
				? pending.name
				: null
	);
</script>

{#if pdfName !== null}
	<div
		role={onOpen ? undefined : 'img'}
		aria-label={onOpen ? undefined : alt}
		class={cn(
			'flex flex-col items-center justify-center gap-1 bg-muted p-1 text-muted-foreground',
			onOpen && 'gap-2 px-8 py-10 text-sm',
			className
		)}
		data-testid="document-pdf"
	>
		<FileText class="size-6 shrink-0" aria-hidden="true" />
		<span class={cn('w-full truncate text-center', !onOpen && 'text-xs')} title={pdfName}>
			{pdfName}
		</span>
		{#if onOpen}
			<Button class="mt-2" onclick={onOpen}>
				<ExternalLink aria-hidden="true" />
				{m('ExpenseDocuments.openPdf')}
			</Button>
		{/if}
	</div>
{:else if waiting}
	<div class={cn('animate-pulse bg-muted', className)} aria-hidden="true"></div>
{:else}
	<DocumentImage {doc} {thumb} {alt} class={className} />
{/if}
