<script lang="ts">
	import { m } from '#lib/i18n/index.svelte.js';
	import { CircleAlert, X } from '@lucide/svelte';
	import { Button } from '#lib/components/ui/button/index.js';

	/**
	 * What the device's storage needs the user to know: the browser cleared the local copy (can be
	 * dismissed), or there is not enough room, which stays until it is fixed.
	 */
	let {
		evicted = false,
		warning = null,
		onDismiss
	}: {
		evicted?: boolean;
		warning?: 'unsaved' | 'full' | 'near' | null;
		onDismiss?: () => void;
	} = $props();
</script>

{#if evicted || warning}
	<div class="border-b bg-muted" data-testid="storage-notices">
		<div class="mx-auto flex max-w-4xl flex-col divide-y px-4">
			{#if evicted}
				<div role="status" class="flex items-start gap-3 py-2 text-sm" data-testid="evicted-notice">
					<CircleAlert class="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
					<p class="min-w-0 flex-1">
						<span class="font-medium">{m('StorageNotice.evicted.message')}</span>
						<span class="text-muted-foreground">{m('StorageNotice.evicted.detail')}</span>
					</p>
					<Button
						variant="ghost"
						size="icon-xs"
						aria-label={m('StorageNotice.dismiss')}
						onclick={onDismiss}
					>
						<X aria-hidden="true" />
					</Button>
				</div>
			{/if}
			{#if warning}
				<div
					role="alert"
					class="flex items-start gap-3 py-2 text-sm"
					data-testid="storage-warning"
					data-warning={warning}
				>
					<CircleAlert class="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
					<p class="min-w-0 flex-1">
						<span class="font-medium">{m(`StorageNotice.${warning}.message`)}</span>
						<span class="text-muted-foreground">{m(`StorageNotice.${warning}.detail`)}</span>
					</p>
				</div>
			{/if}
		</div>
	</div>
{/if}
