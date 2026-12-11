<script lang="ts">
	import { m } from '#lib/i18n/index.svelte.js';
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
	import { memberErrorMessage } from '#lib/groups/members.js';
	import { repo } from '#lib/repo/index.js';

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
			toast.success(m('GroupsPage.inviteCopied'));
		} catch {
			toast.error(m('GroupsPage.inviteFailed'));
		}
	}

	function askToLeave(card: GroupCard) {
		if (card.isOwner) {
			toast.error(m('GroupsPage.ownerCannotLeave'));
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
			throw new Error(memberErrorMessage(err, m('GroupsPage.leaveFailed')));
		}
		toast.success(m('GroupsPage.left', { name: card.name }));
		await groups.refresh();
	}
</script>

<svelte:head><title>{m('PageTitle.groups')}</title></svelte:head>

<PageHeader title={m('Header.groups')}>
	{#snippet actions()}
		<OnlineOnly reason={m('GroupsPage.createOffline')}>
			{#snippet children({ disabled })}
				<Button href="/groups/new" {disabled}><Plus /> {m('Groups.createGroup')}</Button>
			{/snippet}
		</OnlineOnly>
	{/snippet}
</PageHeader>

{#if loading}
	<Shimmer rows={3} />
{:else if unavailable}
	<ErrorState
		title={m('GroupsPage.unavailableTitle')}
		error={m('GroupsPage.unavailableHint')}
		retry={() => void groups.refresh()}
	/>
{:else if groups.cards.length === 0}
	<EmptyState
		title={m('GroupsPage.emptyTitle')}
		description={m('GroupsPage.emptyHint')}
		icon={Users}
	>
		<OnlineOnly reason={m('GroupsPage.createOffline')}>
			{#snippet children({ disabled })}
				<Button href="/groups/new" {disabled}><Plus /> {m('Groups.createGroup')}</Button>
			{/snippet}
		</OnlineOnly>
	</EmptyState>
{:else}
	<ul class="divide-y rounded-xl border bg-card" aria-label={m('Header.groups')}>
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
	title={leaving ? m('GroupsPage.leaveTitle', { name: leaving.name }) : ''}
	description={m('GroupsPage.leaveDescription')}
	confirmLabel={m('GroupsPage.leaveConfirm')}
	onConfirm={confirmLeave}
/>
