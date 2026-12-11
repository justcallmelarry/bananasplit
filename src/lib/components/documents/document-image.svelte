<script lang="ts">
	import { ImageOff } from '@lucide/svelte';
	import { documentUrl } from '#lib/api/documents.js';
	import { m } from '#lib/i18n/index.svelte.js';
	import { cn } from '#lib/utils.js';

	/**
	 * A stored picture. Protected files are fetched with a short-lived token, so the address is
	 * built here; an image that fails once is retried with a fresh token before it gives up.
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

	async function load(refreshToken: boolean) {
		if (!doc.file) {
			failed = true;
			return;
		}
		try {
			url = await documentUrl(doc, { thumb, refreshToken });
			failed = false;
		} catch {
			failed = true;
		}
	}

	$effect(() => {
		void [doc.id, doc.file, thumb];
		retried = false;
		url = null;
		failed = false;
		load(false);
	});

	function broken() {
		if (retried) {
			failed = true;
			return;
		}
		retried = true;
		load(true);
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
