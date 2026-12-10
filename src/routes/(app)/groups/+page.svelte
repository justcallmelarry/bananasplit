<script lang="ts">
	import { Plus, Users } from '@lucide/svelte';
	import { toast } from 'svelte-sonner';
	import { leaveGroup } from '#lib/api/groups.js';
	import ConfirmDialog from '#lib/components/app/confirm-dialog.svelte';
	import EmptyState from '#lib/components/app/empty-state.svelte';
	import ErrorState from '#lib/components/app/error-state.svelte';
	import OnlineOnly from '#lib/components/app/online-only.svelte';
	import PageHeader from '#lib/components/app/page-header.svelte';
	import Shimmer from '#lib/components/app/shimmer.svelte';
	import GroupRow from '#lib/components/groups/group-row.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { inviteUrl, type GroupCard } from '#lib/groups/group-list.js';
	import { isNetworkError } from '#lib/pb-errors.js';
	import { repo } from '#lib/repo/index.js';

	const t = {
		title: 'Groups',
		create: 'Create group',
		createOffline: 'Creating a group needs a connection.',
		emptyTitle: 'No groups yet',
		emptyHint: 'Create a group to start splitting costs, or open an invite link a friend sent you.',
		unavailableTitle: "Couldn't load your groups",
		unavailableHint: 'Check your connection and try again.',
		inviteCopied: 'Invite link copied',
		inviteFailed: "Couldn't copy the link. Copy it from the group's settings instead.",
		ownerCannotLeave: 'You cannot leave groups you have created.',
		leaveTitle: (name: string) => `Leave ${name}?`,
		leaveDescription:
			'You will lose access to this group. Your expenses stay, and you can rejoin with an invite link.',
		leaveConfirm: 'Leave group',
		left: (name: string) => `You left ${name}`,
		leaveOffline: "You're offline. Leaving a group needs a connection.",
		leaveFailed: "Couldn't leave the group. Try again."
	};

	const groups = $derived(repo.groups);
	const sync = $derived(groups.sync);
	const loading = $derived(
		!groups.ready || (!groups.synced && groups.cards.length === 0 && sync.status === 'syncing')
	);
	const unavailable = $derived(!groups.synced && groups.cards.length === 0 && !loading);

	let leaving = $state<GroupCard | null>(null);
	let leaveOpen = $state(false);

	async function toggleFavorite(card: GroupCard) {
		try {
			await groups.setFavorite(card.id, !card.favorite);
		} catch {
			toast.error("Couldn't save the change on this device.");
		}
	}

	async function copyInvite(card: GroupCard) {
		try {
			await navigator.clipboard.writeText(inviteUrl(location.origin, card.inviteKey));
			toast.success(t.inviteCopied);
		} catch {
			toast.error(t.inviteFailed);
		}
	}

	function askToLeave(card: GroupCard) {
		if (card.isOwner) {
			toast.error(t.ownerCannotLeave);
			return;
		}
		leaving = card;
		leaveOpen = true;
	}

	async function confirmLeave() {
		const card = leaving;
		if (!card) return;
		try {
			await leaveGroup(card.id);
		} catch (err) {
			throw new Error(isNetworkError(err) ? t.leaveOffline : t.leaveFailed);
		}
		toast.success(t.left(card.name));
		await groups.refresh();
	}
</script>

<svelte:head><title>Groups · bananasplit</title></svelte:head>

<PageHeader title={t.title}>
	{#snippet actions()}
		<OnlineOnly reason={t.createOffline}>
			{#snippet children({ disabled })}
				<Button href="/groups/new" {disabled}><Plus /> {t.create}</Button>
			{/snippet}
		</OnlineOnly>
	{/snippet}
</PageHeader>

{#if loading}
	<Shimmer rows={3} />
{:else if unavailable}
	<ErrorState
		title={t.unavailableTitle}
		error={t.unavailableHint}
		retry={() => void groups.refresh()}
	/>
{:else if groups.cards.length === 0}
	<EmptyState title={t.emptyTitle} description={t.emptyHint} icon={Users}>
		<OnlineOnly reason={t.createOffline}>
			{#snippet children({ disabled })}
				<Button href="/groups/new" {disabled}><Plus /> {t.create}</Button>
			{/snippet}
		</OnlineOnly>
	</EmptyState>
{:else}
	<ul class="divide-y rounded-xl border bg-card" aria-label={t.title}>
		{#each groups.cards as card (card.id)}
			<GroupRow
				{card}
				onToggleFavorite={() => toggleFavorite(card)}
				onCopyInvite={() => copyInvite(card)}
				onLeave={() => askToLeave(card)}
			/>
		{/each}
	</ul>
{/if}

<ConfirmDialog
	bind:open={leaveOpen}
	title={leaving ? t.leaveTitle(leaving.name) : ''}
	description={t.leaveDescription}
	confirmLabel={t.leaveConfirm}
	onConfirm={confirmLeave}
/>
