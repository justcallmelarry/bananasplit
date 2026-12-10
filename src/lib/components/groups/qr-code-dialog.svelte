<script lang="ts">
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

	const t = {
		title: 'Invite with a QR code',
		description: (name: string) => `Scan this with a phone camera to join ${name}.`,
		alt: (name: string) => `QR code of the invite link for ${name}`,
		failed: "Couldn't create the QR code. Copy the link instead."
	};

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
			<Dialog.Title>{t.title}</Dialog.Title>
			<Dialog.Description>{t.description(groupName)}</Dialog.Description>
		</Dialog.Header>
		<div class="flex min-h-64 items-center justify-center">
			{#if image}
				<img src={image} alt={t.alt(groupName)} class="size-64 rounded-lg" />
			{:else if failed}
				<InlineError message={t.failed} />
			{:else}
				<Spinner class="size-6" />
			{/if}
		</div>
		<p class="text-center text-xs break-all text-muted-foreground">{url}</p>
	</Dialog.Content>
</Dialog.Root>
