<script lang="ts">
	import { copyText } from '#lib/clipboard.js';
	import { m } from '#lib/i18n/index.svelte.js';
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

	const url = $derived(inviteUrl(location.origin, inviteKey));
	const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

	let copied = $state(false);
	let copiedTimer: ReturnType<typeof setTimeout> | undefined;
	let qrOpen = $state(false);
	let renewOpen = $state(false);

	async function copy() {
		if (!(await copyText(url))) {
			toast.error(m('InviteLink.copyFailed'));
			return;
		}
		toast.success(m('InviteLink.copied'));
		copied = true;
		clearTimeout(copiedTimer);
		copiedTimer = setTimeout(() => (copied = false), 3000);
	}

	async function share() {
		try {
			await navigator.share({
				title: groupName,
				text: m('InviteLink.shareText', { name: groupName }),
				url
			});
		} catch (err) {
			// Closing the share sheet is not a failure.
			if (!(err instanceof DOMException && err.name === 'AbortError'))
				toast.error(m('InviteLink.copyFailed'));
		}
	}

	async function renew() {
		try {
			await regenerateInvite(groupId);
		} catch (err) {
			throw new Error(
				isNetworkError(err) ? m('InviteLink.renewNetwork') : m('InviteLink.renewFailed')
			);
		}
		toast.success(m('InviteLink.renewed'));
		await onRegenerated();
	}
</script>

<SectionCard title={m('InviteLink.title')} description={m('InviteLink.description')}>
	<div class="flex flex-col gap-3">
		<div class="flex gap-2">
			<Input
				readonly
				value={url}
				aria-label={m('InviteLink.label')}
				onfocus={(e) => e.currentTarget.select()}
			/>
			<Button variant="outline" size="icon" aria-label={m('Share.copyLink')} onclick={copy}>
				{#if copied}<Check />{:else}<Copy />{/if}
			</Button>
		</div>
		<div class="flex flex-wrap gap-2">
			<Button variant="outline" onclick={() => (qrOpen = true)}>
				<QrCode />
				{m('InviteLink.qr')}
			</Button>
			{#if canShare}
				<Button variant="outline" onclick={share}>
					<Share2 />
					{m('Stats.ByParticipant.share')}
				</Button>
			{/if}
			{#if isOwner}
				<OnlineOnly reason={m('InviteLink.renewOffline')}>
					{#snippet children({ disabled })}
						<Button variant="outline" {disabled} onclick={() => (renewOpen = true)}>
							<RefreshCw />
							{m('InviteLink.renew')}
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
	title={m('InviteLink.renewTitle')}
	description={m('InviteLink.renewDescription')}
	confirmLabel={m('InviteLink.renewConfirm')}
	variant="default"
	onConfirm={renew}
/>
