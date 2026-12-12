<script lang="ts">
	import { ImageOff } from '@lucide/svelte';
	import { documentUrl } from '#lib/api/documents.js';
	import { connectivity } from '#lib/connectivity/connectivity.svelte.js';
	import { repo } from '#lib/repo/index.js';
	import { m } from '#lib/i18n/index.svelte.js';
	import { cn } from '#lib/utils.js';

	/**
	 * A stored picture. Protected files are fetched with a short-lived token, so the address is
	 * built here; an image that fails once is retried with a fresh token before it gives up.
	 * A picture that has no file yet is one still waiting on this device (bananasplit#60), shown
	 * from the copy kept here. A picture of a synced document is kept on the device once it has
	 * been shown (`repo.documentFiles`) and is shown from that copy when the server cannot be
	 * reached (bananasplit#84).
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
	let held: { url: string; release: () => void } | null = null;
	let run = 0;

	async function showKept(mine: number): Promise<boolean> {
		const copy = await repo.documentFiles?.acquire(doc, thumb);
		if (mine !== run) {
			copy?.release();
			return true;
		}
		if (!copy) return false;
		held?.release();
		held = copy;
		url = copy.url;
		failed = false;
		return true;
	}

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
		if (!connectivity.online && (await showKept(mine))) return;
		try {
			const address = await documentUrl(doc, { thumb, refreshToken });
			if (mine !== run) return;
			url = address;
			failed = false;
		} catch {
			if (mine === run && !(await showKept(mine))) failed = true;
		}
	}

	$effect(() => {
		void [doc.id, doc.file, thumb, connectivity.online];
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

	async function broken() {
		if (url && url === held?.url) {
			failed = true;
			return;
		}
		if (retried || !doc.file) {
			if (!doc.file || !(await showKept(run))) failed = true;
			return;
		}
		retried = true;
		void load(true, run);
	}

	function shown() {
		if (doc.file && url && url !== held?.url) void repo.documentFiles?.remember(doc, thumb);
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
	<img src={url} {alt} class={className} loading="lazy" onload={shown} onerror={broken} />
{:else}
	<div class={cn('animate-pulse bg-muted', className)} aria-hidden="true"></div>
{/if}
