<script lang="ts">
	import { Camera, ImagePlus, X } from '@lucide/svelte';
	import { onDestroy, untrack } from 'svelte';
	import { deleteDocument, UploadCancelled, uploadDocument } from '#lib/api/documents.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import { connectivity } from '#lib/connectivity/connectivity.svelte.js';
	import type { DocumentRow } from '#lib/db/types.js';
	import { DOCUMENT_THUMB } from '#lib/documents/limits.js';
	import { DocumentError, prepareDocument } from '#lib/documents/prepare.js';
	import { m } from '#lib/i18n/index.svelte.js';
	import { repo } from '#lib/repo/index.js';
	import { EXPENSE_DOCUMENTS_MAX } from '#lib/rules.js';
	import { cn } from '#lib/utils.js';
	import DocumentPreview from './document-preview.svelte';
	import DocumentViewer from './document-viewer.svelte';

	/**
	 * Receipt photos and PDFs on an expense (bananasplit#41, bananasplit#142). Pictures upload as soon as they are picked,
	 * unattached; `ids` is what the expense is saved with, so removing a picture the expense
	 * already has only takes it off the list and the server deletes it on save. One uploaded in
	 * this visit is deleted straight away, and the hourly cleanup catches any left behind.
	 *
	 * Without a connection (or when the upload cannot get through) a picture is kept on this device
	 * under the id it will have, listed like any other, and the outbox uploads it before the
	 * expense (bananasplit#60). Ones picked in this visit that no saved change lists are dropped
	 * when the form closes.
	 */
	let {
		groupId,
		ids = $bindable(),
		known,
		busy = $bindable(false)
	}: {
		groupId: string;
		ids: string[];
		/** What is known of the documents already on the expense. */
		known: readonly Pick<DocumentRow, 'id' | 'file'>[];
		/** True while a picture is being prepared or uploaded. */
		busy?: boolean;
	} = $props();

	type Upload = { key: number; name: string; fraction: number | null; controller: AbortController };

	type Shown = { file: string; fresh: boolean; pending: boolean };
	let files = $state<Record<string, Shown>>(
		untrack(() =>
			Object.fromEntries(
				known.map((d) => [d.id, { file: d.file, fresh: false, pending: d.file === '' }])
			)
		)
	);
	let uploads = $state<Upload[]>([]);
	let problems = $state<string[]>([]);
	let dragging = $state(false);
	let viewing = $state(false);
	let viewIndex = $state(0);
	let picker = $state<HTMLInputElement | null>(null);
	let camera = $state<HTMLInputElement | null>(null);
	let counter = 0;

	const shown = $derived(
		ids.flatMap((id) =>
			files[id] ? [{ id, file: files[id].file, pending: files[id].pending }] : []
		)
	);
	const anyPending = $derived(shown.some((doc) => doc.pending));
	const full = $derived(ids.length + uploads.length >= EXPENSE_DOCUMENTS_MAX);

	$effect(() => {
		busy = uploads.length > 0;
	});

	async function addOne(file: File, upload: Upload) {
		try {
			const image = await prepareDocument(file);
			if (upload.controller.signal.aborted) return;
			if (connectivity.online) {
				try {
					upload.fraction = 0;
					const stored = await uploadDocument(groupId, image, {
						signal: upload.controller.signal,
						onProgress: (fraction) => (upload.fraction = fraction)
					});
					files[stored.id] = { file: stored.file, fresh: true, pending: false };
					ids = [...ids, stored.id];
					return;
				} catch (err) {
					if (!(err instanceof DocumentError && err.problem === 'offline')) throw err;
				}
			}
			const id = await repo.pendingDocuments!.stash(groupId, image);
			files[id] = { file: '', fresh: true, pending: true };
			ids = [...ids, id];
		} catch (err) {
			if (err instanceof UploadCancelled) return;
			const problem = err instanceof DocumentError ? err.problem : 'uploadFailed';
			problems.push(m(`ExpenseDocuments.errors.${problem}`, { name: file.name }));
		} finally {
			uploads = uploads.filter((u) => u.key !== upload.key);
		}
	}

	function cancel(upload: Upload) {
		upload.controller.abort();
		uploads = uploads.filter((u) => u.key !== upload.key);
	}

	async function add(picked: Iterable<File>) {
		const list = [...picked];
		if (list.length === 0) return;
		problems = [];
		const room = Math.max(0, EXPENSE_DOCUMENTS_MAX - ids.length - uploads.length);
		if (list.length > room)
			problems.push(m('ExpenseDocuments.full', { max: EXPENSE_DOCUMENTS_MAX }));
		const chosen = list.slice(0, room);
		uploads.push(
			...chosen.map((file) => ({
				key: ++counter,
				name: file.name,
				fraction: null,
				controller: new AbortController()
			}))
		);
		// Only what the state holds is reactive, so progress is written to these, not to the pushed objects.
		const tracked = uploads.slice(uploads.length - chosen.length);
		for (const [i, file] of chosen.entries()) {
			if (!tracked[i].controller.signal.aborted) await addOne(file, tracked[i]);
		}
	}

	function picked(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const chosen = [...(input.files ?? [])];
		input.value = '';
		void add(chosen);
	}

	function dropped(event: DragEvent) {
		event.preventDefault();
		dragging = false;
		void add(event.dataTransfer?.files ?? []);
	}

	function remove(id: string) {
		const { fresh, pending } = files[id] ?? { fresh: false, pending: false };
		ids = ids.filter((existing) => existing !== id);
		if (!fresh) return;
		if (pending) void repo.pendingDocuments?.release([id]);
		else deleteDocument(id).catch(() => {});
	}

	onDestroy(() => {
		const mine = Object.entries(files)
			.filter(([, shown]) => shown.fresh && shown.pending)
			.map(([id]) => id);
		if (mine.length > 0) void repo.pendingDocuments?.release(mine);
	});

	function view(index: number) {
		viewIndex = index;
		viewing = true;
	}
</script>

<section
	class={cn('grid gap-3 rounded-md border p-3', dragging && 'border-ring bg-accent')}
	aria-labelledby="expense-documents-title"
	data-testid="expense-documents"
	ondragover={(event) => {
		event.preventDefault();
		dragging = true;
	}}
	ondragleave={() => (dragging = false)}
	ondrop={dropped}
>
	<div>
		<h2 id="expense-documents-title" class="text-sm font-medium">{m('ExpenseDocuments.title')}</h2>
		<p class="text-sm text-muted-foreground">{m('ExpenseDocuments.hint')}</p>
	</div>

	{#if shown.length > 0 || uploads.length > 0}
		<ul class="grid grid-cols-[repeat(auto-fill,minmax(5rem,1fr))] gap-2" data-testid="documents">
			{#each shown as doc, i (doc.id)}
				<li class="relative">
					<button
						type="button"
						class="block size-20 overflow-hidden rounded-md border"
						aria-label={m('ExpenseDocuments.open', { index: i + 1 })}
						onclick={() => view(i)}
					>
						<DocumentPreview
							{doc}
							thumb={DOCUMENT_THUMB}
							alt={m('ExpenseDocuments.open', { index: i + 1 })}
							class="size-full object-cover"
						/>
					</button>
					{#if doc.pending}
						<span
							class="pointer-events-none absolute start-1 bottom-1 rounded-sm bg-secondary px-1 text-xs text-secondary-foreground"
							data-testid="document-pending"
						>
							{m('ExpenseDocuments.pending')}
						</span>
					{/if}
					<Button
						type="button"
						variant="secondary"
						size="icon-xs"
						class="absolute end-1 top-1 rounded-full"
						aria-label={m('ExpenseDocuments.remove', { index: i + 1 })}
						onclick={() => remove(doc.id)}
					>
						<X aria-hidden="true" />
					</Button>
				</li>
			{/each}
			{#each uploads as upload (upload.key)}
				<li
					class="relative flex size-20 flex-col items-center justify-center gap-1 rounded-md border bg-muted text-xs"
					title={m('ExpenseDocuments.uploading', { name: upload.name })}
					data-testid="document-uploading"
				>
					<Spinner aria-label={m('ExpenseDocuments.uploading', { name: upload.name })} />
					{#if upload.fraction !== null}
						<span data-testid="document-progress">
							{m('ExpenseDocuments.progress', { fraction: upload.fraction })}
						</span>
					{/if}
					<Button
						type="button"
						variant="secondary"
						size="icon-xs"
						class="absolute end-1 top-1 rounded-full"
						aria-label={m('ExpenseDocuments.cancel', { name: upload.name })}
						onclick={() => cancel(upload)}
					>
						<X aria-hidden="true" />
					</Button>
				</li>
			{/each}
		</ul>
	{/if}

	{#each problems as problem (problem)}
		<p class="text-sm text-destructive" role="alert">{problem}</p>
	{/each}

	{#if anyPending}
		<p class="text-sm text-muted-foreground" data-testid="documents-pending-note">
			{m('ExpenseDocuments.pendingNote')}
		</p>
	{/if}

	<div class="flex flex-wrap items-center gap-2">
		<Button type="button" variant="outline" disabled={full} onclick={() => picker?.click()}>
			<ImagePlus aria-hidden="true" />
			{m('ExpenseDocuments.add')}
		</Button>
		<Button
			type="button"
			variant="outline"
			class="hidden pointer-coarse:inline-flex"
			disabled={full}
			onclick={() => camera?.click()}
		>
			<Camera aria-hidden="true" />
			{m('ExpenseDocuments.camera')}
		</Button>
		<span class="text-sm text-muted-foreground pointer-coarse:hidden">
			{m('ExpenseDocuments.drop')}
		</span>
	</div>

	<input
		bind:this={picker}
		type="file"
		class="sr-only"
		tabindex="-1"
		aria-hidden="true"
		accept="image/*,.heic,.heif,application/pdf,.pdf"
		multiple
		data-testid="document-picker"
		onchange={picked}
	/>
	<input
		bind:this={camera}
		type="file"
		class="sr-only"
		tabindex="-1"
		aria-hidden="true"
		accept="image/*"
		capture="environment"
		onchange={picked}
	/>
</section>

<DocumentViewer bind:open={viewing} documents={shown} bind:index={viewIndex} />
