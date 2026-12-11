<script lang="ts">
	import { ImageOff } from '@lucide/svelte';
	import { documentUrl } from '#lib/api/documents.js';
	import { repo } from '#lib/repo/index.js';
	import { m } from '#lib/i18n/index.svelte.js';
	import { cn } from '#lib/utils.js';

	/**
	 * A stored picture. Protected files are fetched with a short-lived token, so the address is
	 * built here; an image that fails once is retried with a fresh token before it gives up.
	 * A picture that has no file yet is one still waiting on this device (bananasplit#60), shown
	 * from the copy kept here.
	 */
	let {
		doc,
		thumb,
		alt,
		class: className
	}: {
		doc: { id: string; file: string };
		thumb?: string;
		alt: string;
		class?: string;
	} = $props();

	let url = $state<string | null>(null);
	let failed = $state(false);
	let retried = false;
	let held: { release: () => void } | null = null;
	let run = 0;

	async function load(refreshToken: boolean, mine: number) {
		if (!doc.file) {
			const copy = await repo.pendingDocuments?.acquire(doc.id);
			if (mine !== run) {
				copy?.release();
				return;
			}
			if (!copy) {
				failed = true;
				return;
			}
			held = copy;
			url = copy.url;
			failed = false;
			return;
		}
		try {
			const address = await documentUrl(doc, { thumb, refreshToken });
			if (mine !== run) return;
			url = address;
			failed = false;
		} catch {
			if (mine === run) failed = true;
		}
	}

	$effect(() => {
		void [doc.id, doc.file, thumb];
		retried = false;
		url = null;
		failed = false;
		const mine = ++run;
		void load(false, mine);
		return () => {
			run++;
			held?.release();
			held = null;
		};
	});

	function broken() {
		if (retried || !doc.file) {
			failed = true;
			return;
		}
		retried = true;
		void load(true, run);
	}
</script>

{#if failed}
	<div
		role="img"
		aria-label={alt}
		title={m('ExpenseDocuments.unavailable')}
		class={cn('flex items-center justify-center bg-muted text-muted-foreground', className)}
	>
		<ImageOff class="size-5" aria-hidden="true" />
	</div>
{:else if url}
	<img src={url} {alt} class={className} loading="lazy" onerror={broken} />
{:else}
	<div class={cn('animate-pulse bg-muted', className)} aria-hidden="true"></div>
{/if}
