<script lang="ts">
	import { Camera, ImagePlus, X } from '@lucide/svelte';
	import { untrack } from 'svelte';
	import { deleteDocument, uploadDocument } from '#lib/api/documents.js';
	import OnlineOnly from '#lib/components/app/online-only.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import type { DocumentRow } from '#lib/db/types.js';
	import { DocumentError, prepareImage } from '#lib/documents/prepare.js';
	import { m } from '#lib/i18n/index.svelte.js';
	import { EXPENSE_DOCUMENTS_MAX } from '#lib/rules.js';
	import { cn } from '#lib/utils.js';
	import DocumentImage from './document-image.svelte';
	import DocumentViewer from './document-viewer.svelte';

	/**
	 * Receipt photos on an expense (bananasplit#41). Pictures upload as soon as they are picked,
	 * unattached; `ids` is what the expense is saved with, so removing a picture the expense
	 * already has only takes it off the list and the server deletes it on save. One uploaded in
	 * this visit is deleted straight away, and the hourly cleanup catches any left behind.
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

	type Upload = { key: number; name: string };

	let files = $state<Record<string, { file: string; fresh: boolean }>>(
		untrack(() => Object.fromEntries(known.map((d) => [d.id, { file: d.file, fresh: false }])))
	);
	let uploads = $state<Upload[]>([]);
	let problems = $state<string[]>([]);
	let dragging = $state(false);
	let viewing = $state(false);
	let viewIndex = $state(0);
	let picker = $state<HTMLInputElement | null>(null);
	let camera = $state<HTMLInputElement | null>(null);
	let counter = 0;

	const shown = $derived(ids.flatMap((id) => (files[id] ? [{ id, file: files[id].file }] : [])));
	const full = $derived(ids.length + uploads.length >= EXPENSE_DOCUMENTS_MAX);

	$effect(() => {
		busy = uploads.length > 0;
	});

	async function addOne(file: File, key: number) {
		try {
			const image = await prepareImage(file);
			const stored = await uploadDocument(groupId, image);
			files[stored.id] = { file: stored.file, fresh: true };
			ids = [...ids, stored.id];
		} catch (err) {
			const problem = err instanceof DocumentError ? err.problem : 'uploadFailed';
			problems.push(m(`ExpenseDocuments.errors.${problem}`, { name: file.name }));
		} finally {
			uploads = uploads.filter((u) => u.key !== key);
		}
	}

	async function add(picked: Iterable<File>) {
		const list = [...picked];
		if (list.length === 0) return;
		problems = [];
		const room = Math.max(0, EXPENSE_DOCUMENTS_MAX - ids.length - uploads.length);
		if (list.length > room)
			problems.push(m('ExpenseDocuments.full', { max: EXPENSE_DOCUMENTS_MAX }));
		const entries = list.slice(0, room).map((file) => ({ file, key: ++counter }));
		uploads.push(...entries.map(({ file, key }) => ({ key, name: file.name })));
		for (const { file, key } of entries) await addOne(file, key);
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
		if (!navigator.onLine) return;
		void add(event.dataTransfer?.files ?? []);
	}

	function remove(id: string) {
		const fresh = files[id]?.fresh;
		ids = ids.filter((existing) => existing !== id);
		if (fresh) deleteDocument(id).catch(() => {});
	}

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
		<h3 id="expense-documents-title" class="text-sm font-medium">{m('ExpenseDocuments.title')}</h3>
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
						<DocumentImage
							{doc}
							thumb="100x100"
							alt={m('ExpenseDocuments.open', { index: i + 1 })}
							class="size-full object-cover"
						/>
					</button>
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
					class="flex size-20 items-center justify-center rounded-md border bg-muted"
					title={m('ExpenseDocuments.uploading', { name: upload.name })}
				>
					<Spinner aria-label={m('ExpenseDocuments.uploading', { name: upload.name })} />
				</li>
			{/each}
		</ul>
	{/if}

	{#each problems as problem (problem)}
		<p class="text-sm text-destructive" role="alert">{problem}</p>
	{/each}

	<OnlineOnly reason={m('ExpenseDocuments.offline')} note>
		{#snippet children({ disabled })}
			<div class="flex flex-wrap items-center gap-2">
				<Button
					type="button"
					variant="outline"
					disabled={disabled || full}
					onclick={() => picker?.click()}
				>
					<ImagePlus aria-hidden="true" />
					{m('ExpenseDocuments.add')}
				</Button>
				<Button
					type="button"
					variant="outline"
					class="hidden pointer-coarse:inline-flex"
					disabled={disabled || full}
					onclick={() => camera?.click()}
				>
					<Camera aria-hidden="true" />
					{m('ExpenseDocuments.camera')}
				</Button>
				<span class="text-sm text-muted-foreground pointer-coarse:hidden">
					{m('ExpenseDocuments.drop')}
				</span>
			</div>
		{/snippet}
	</OnlineOnly>

	<input
		bind:this={picker}
		type="file"
		class="sr-only"
		tabindex="-1"
		aria-hidden="true"
		accept="image/*,.heic,.heif"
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
