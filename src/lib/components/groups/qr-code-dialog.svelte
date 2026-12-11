<script lang="ts">
	import { m } from '#lib/i18n/index.svelte.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import InlineError from '#lib/components/app/inline-error.svelte';
	import { inviteQrDataUrl } from '#lib/groups/invite-qr.js';

	/** The invite link as a QR code, for someone standing next to you. */
	let {
		open = $bindable(false),
		url,
		groupName
	}: { open?: boolean; url: string; groupName: string } = $props();

	let image = $state<string | null>(null);
	let failed = $state(false);

	// The link changes when the owner makes a new one; a slower answer for an old link is dropped.
	$effect(() => {
		if (!open) return;
		const current = url;
		image = null;
		failed = false;
		let stale = false;
		inviteQrDataUrl(current).then(
			(dataUrl) => {
				if (!stale) image = dataUrl;
			},
			() => {
				if (!stale) failed = true;
			}
		);
		return () => {
			stale = true;
		};
	});
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-sm">
		<Dialog.Header>
			<Dialog.Title>{m('QrCodeDialog.title')}</Dialog.Title>
			<Dialog.Description>{m('QrCodeDialog.description', { name: groupName })}</Dialog.Description>
		</Dialog.Header>
		<div class="flex min-h-64 items-center justify-center">
			{#if image}
				<img
					src={image}
					alt={m('QrCodeDialog.alt', { name: groupName })}
					class="size-64 rounded-lg"
				/>
			{:else if failed}
				<InlineError message={m('QrCodeDialog.failed')} />
			{:else}
				<Spinner class="size-6" />
			{/if}
		</div>
		<p class="text-center text-xs break-all text-muted-foreground">{url}</p>
	</Dialog.Content>
</Dialog.Root>
