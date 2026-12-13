<script lang="ts">
	import { m } from '#lib/i18n/index.svelte.js';
	import type { Snippet } from 'svelte';
	import { ArrowLeft } from '@lucide/svelte';
	import { Button } from '#lib/components/ui/button/index.js';

	/** The top of every page: optional back link, title (linked by `titleHref`), description, actions. */
	let {
		title,
		titleHref,
		description,
		back,
		actions
	}: {
		title: string;
		titleHref?: string;
		description?: string;
		back?: string;
		actions?: Snippet;
	} = $props();
</script>

<div class="mb-4 flex flex-wrap items-end gap-x-4 gap-y-3">
	<div class="flex min-w-0 flex-1 items-center gap-2">
		{#if back}
			<Button variant="ghost" size="icon" href={back} aria-label={m('Common.back')} class="-ms-2">
				<ArrowLeft class="rtl:-scale-x-100" />
			</Button>
		{/if}
		<div class="min-w-0">
			<h1 class="truncate text-2xl font-semibold">
				{#if titleHref}
					<a
						href={titleHref}
						class="rounded-sm underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
						data-testid="page-title-link"
					>
						{title}
					</a>
				{:else}
					{title}
				{/if}
			</h1>
			{#if description}
				<p class="text-sm text-muted-foreground">{description}</p>
			{/if}
		</div>
	</div>
	{#if actions}
		<div class="flex shrink-0 flex-wrap gap-2">{@render actions()}</div>
	{/if}
</div>
