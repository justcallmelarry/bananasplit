<script lang="ts">
	import { Check, Copy, QrCode, RefreshCw, Share2 } from '@lucide/svelte';
	import { toast } from 'svelte-sonner';
	import { regenerateInvite } from '#lib/api/groups.js';
	import ConfirmDialog from '#lib/components/app/confirm-dialog.svelte';
	import OnlineOnly from '#lib/components/app/online-only.svelte';
	import SectionCard from '#lib/components/app/section-card.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { inviteUrl } from '#lib/groups/group-list.js';
	import { isNetworkError } from '#lib/pb-errors.js';
	import QrCodeDialog from './qr-code-dialog.svelte';

	/**
	 * The group's invite link: copy, QR code, share sheet where the browser has one, and for the
	 * owner a new link that ends the old one. Reading it works offline; making a new one does not.
	 */
	let {
		groupId,
		groupName,
		inviteKey,
		isOwner,
		onRegenerated
	}: {
		groupId: string;
		groupName: string;
		inviteKey: string;
		isOwner: boolean;
		/** Called after the server gave the group a new key, so the caller can refresh its copy. */
		onRegenerated: () => void | Promise<unknown>;
	} = $props();

	const t = {
		title: 'Invite link',
		description: 'Anyone with this link can join the group once they have signed in.',
		label: 'Invite link',
		copy: 'Copy link',
		copied: 'Link copied',
		copyFailed: "Couldn't copy the link. Select it and copy it by hand.",
		qr: 'QR code',
		share: 'Share',
		shareText: (name: string) => `Join ${name} on bananasplit`,
		renew: 'New link',
		renewOffline: 'Creating a new link needs a connection.',
		renewTitle: 'Create a new invite link?',
		renewDescription:
			'The current link stops working right away. People who already joined stay in the group, but anyone you sent the old link to needs the new one.',
		renewConfirm: 'Create new link',
		renewed: 'New invite link created',
		renewNetwork: "You're offline. Creating a new link needs a connection.",
		renewFailed: "Couldn't create a new link. Try again."
	};

	const url = $derived(inviteUrl(location.origin, inviteKey));
	const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

	let copied = $state(false);
	let copiedTimer: ReturnType<typeof setTimeout> | undefined;
	let qrOpen = $state(false);
	let renewOpen = $state(false);

	async function copy() {
		try {
			await navigator.clipboard.writeText(url);
		} catch {
			toast.error(t.copyFailed);
			return;
		}
		toast.success(t.copied);
		copied = true;
		clearTimeout(copiedTimer);
		copiedTimer = setTimeout(() => (copied = false), 3000);
	}

	async function share() {
		try {
			await navigator.share({ title: groupName, text: t.shareText(groupName), url });
		} catch (err) {
			// Closing the share sheet is not a failure.
			if (!(err instanceof DOMException && err.name === 'AbortError')) toast.error(t.copyFailed);
		}
	}

	async function renew() {
		try {
			await regenerateInvite(groupId);
		} catch (err) {
			throw new Error(isNetworkError(err) ? t.renewNetwork : t.renewFailed);
		}
		toast.success(t.renewed);
		await onRegenerated();
	}
</script>

<SectionCard title={t.title} description={t.description}>
	<div class="flex flex-col gap-3">
		<div class="flex gap-2">
			<Input readonly value={url} aria-label={t.label} onfocus={(e) => e.currentTarget.select()} />
			<Button variant="outline" size="icon" aria-label={t.copy} onclick={copy}>
				{#if copied}<Check />{:else}<Copy />{/if}
			</Button>
		</div>
		<div class="flex flex-wrap gap-2">
			<Button variant="outline" onclick={() => (qrOpen = true)}><QrCode /> {t.qr}</Button>
			{#if canShare}
				<Button variant="outline" onclick={share}><Share2 /> {t.share}</Button>
			{/if}
			{#if isOwner}
				<OnlineOnly reason={t.renewOffline}>
					{#snippet children({ disabled })}
						<Button variant="outline" {disabled} onclick={() => (renewOpen = true)}>
							<RefreshCw />
							{t.renew}
						</Button>
					{/snippet}
				</OnlineOnly>
			{/if}
		</div>
	</div>
</SectionCard>

<QrCodeDialog bind:open={qrOpen} {url} {groupName} />

<ConfirmDialog
	bind:open={renewOpen}
	title={t.renewTitle}
	description={t.renewDescription}
	confirmLabel={t.renewConfirm}
	variant="default"
	onConfirm={renew}
/>
