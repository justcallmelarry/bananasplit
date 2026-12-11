<script lang="ts">
	import { m } from '#lib/i18n/index.svelte.js';
	import { CircleAlert } from '@lucide/svelte';
	import { auth } from '#lib/auth.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
</script>

{#if auth.needsReauth}
	<div role="status" class="border-b bg-muted" data-testid="session-banner">
		<div class="mx-auto flex max-w-4xl items-center gap-3 px-4 py-2 text-sm">
			<CircleAlert class="size-4 shrink-0 text-warning" aria-hidden="true" />
			<p class="min-w-0 flex-1">
				<span class="font-medium">{m('SessionBanner.message')}</span>
				<span class="hidden text-muted-foreground sm:inline">{m('SessionBanner.detail')}</span>
			</p>
			<Button size="sm" onclick={() => (auth.reauthPrompt = true)}>
				{m('SessionBanner.action')}
			</Button>
		</div>
	</div>
{/if}
