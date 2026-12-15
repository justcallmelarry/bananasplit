<script lang="ts">
	import { copyText } from '#lib/clipboard.js';
	import { m } from '#lib/i18n/index.svelte.js';
	import { Check, Copy, QrCode, RefreshCw, Send, Share2 } from '@lucide/svelte';
	import { toast } from 'svelte-sonner';
	import { regenerateInvite, sendInviteEmail } from '#lib/api/groups.js';
	import { emailSchema } from '#lib/auth-schemas.js';
	import ConfirmDialog from '#lib/components/app/confirm-dialog.svelte';
	import FormField from '#lib/components/app/form-field.svelte';
	import OnlineOnly from '#lib/components/app/online-only.svelte';
	import SectionCard from '#lib/components/app/section-card.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as InputGroup from '#lib/components/ui/input-group/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import { config } from '#lib/config.svelte.js';
	import { inviteEmailErrorMessage } from '#lib/groups/invite-email.js';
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
	let address = $state('');
	let addressError = $state('');
	let sending = $state(false);

	async function sendMail(event: SubmitEvent) {
		event.preventDefault();
		const parsed = emailSchema.safeParse(address);
		if (!parsed.success) {
			addressError = m(
				parsed.error.issues[0]?.message === 'emailRequired'
					? 'InviteLink.email.required'
					: 'InviteLink.email.invalid'
			);
			return;
		}
		addressError = '';
		sending = true;
		try {
			await sendInviteEmail(groupId, parsed.data);
			toast.success(m('InviteLink.email.sent', { email: parsed.data }));
			address = '';
		} catch (err) {
			toast.error(inviteEmailErrorMessage(err));
		} finally {
			sending = false;
		}
	}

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
			// The link goes in the text, not `url`: the iOS share sheet's Copy takes only `text`.
			await navigator.share({
				title: groupName,
				text: m('InviteLink.shareText', { name: groupName, url })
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
		<InputGroup.Root>
			<InputGroup.Input
				readonly
				value={url}
				aria-label={m('InviteLink.label')}
				onfocus={(e) => e.currentTarget.select()}
			/>
			<InputGroup.Addon align="inline-end">
				<InputGroup.Button size="icon-sm" aria-label={m('Share.copyLink')} onclick={copy}>
					{#if copied}<Check />{:else}<Copy />{/if}
				</InputGroup.Button>
			</InputGroup.Addon>
		</InputGroup.Root>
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
	{#if config.current.enableInviteEmail}
		<form class="mt-4 flex flex-col gap-2 border-t pt-4" novalidate onsubmit={sendMail}>
			<OnlineOnly reason={m('InviteLink.email.offline')} note>
				{#snippet children({ disabled })}
					<FormField
						id="invite-email"
						label={m('InviteLink.email.label')}
						description={m('InviteLink.email.help')}
						error={addressError}
					>
						{#snippet children({ id, invalid, describedBy })}
							<InputGroup.Root data-disabled={disabled || undefined}>
								<InputGroup.Input
									{id}
									type="email"
									bind:value={address}
									autocomplete="off"
									inputmode="email"
									placeholder={m('InviteLink.email.placeholder')}
									aria-invalid={invalid}
									aria-describedby={describedBy}
									{disabled}
								/>
								<InputGroup.Addon align="inline-end">
									<InputGroup.Button
										type="submit"
										size="icon-sm"
										disabled={disabled || sending}
										aria-label={m('InviteLink.email.send')}
									>
										{#if sending}<Spinner />{:else}<Send />{/if}
									</InputGroup.Button>
								</InputGroup.Addon>
							</InputGroup.Root>
						{/snippet}
					</FormField>
				{/snippet}
			</OnlineOnly>
		</form>
	{/if}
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
