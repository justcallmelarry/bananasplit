<script lang="ts">
	import { copyText } from '#lib/clipboard.js';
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
	import GlobalBalanceCard from '#lib/components/groups/global-balance-card.svelte';
	import GroupRow from '#lib/components/groups/group-row.svelte';
	import UnarchiveGroupButton from '#lib/components/groups/unarchive-group-button.svelte';
	import RestoreGroupButton from '#lib/components/groups/restore-group-button.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { formatDateOnly } from '#lib/format.js';
	import { formatPrefs } from '#lib/format-prefs.svelte.js';
	import { canRestore, deletionDay } from '#lib/groups/deletion.js';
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
			toast.error(m('GroupsPage.favoriteFailed'));
		}
	}

	async function copyInvite(card: GroupCard) {
		if (await copyText(inviteUrl(location.origin, card.inviteKey))) {
			toast.success(m('GroupsPage.inviteCopied'));
		} else {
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
{:else if groups.cards.length === 0 && groups.scheduled.length === 0 && groups.archived.length === 0}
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
	{#if groups.globalBalance.length > 0}
		<GlobalBalanceCard balances={groups.globalBalance} />
	{/if}
	{#if groups.cards.length > 0}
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
	{#if groups.archived.length > 0}
		<details class="mt-8 rounded-xl border bg-card" data-testid="archived-groups">
			<summary class="cursor-pointer px-4 py-3 text-sm font-semibold text-muted-foreground">
				{m('GroupArchive.listTitle', { count: groups.archived.length })}
			</summary>
			<ul class="divide-y border-t">
				{#each groups.archived as item (item.id)}
					<li class="flex min-h-14 items-center gap-3 px-4 py-2.5">
						<a href={`/groups/${item.id}/expenses`} class="min-w-0 flex-1">
							<span class="block truncate font-medium">{item.name}</span>
							<span class="block text-sm text-muted-foreground">
								{m('GroupArchive.row', {
									date: formatDateOnly(
										item.archivedAt.slice(0, 10),
										formatPrefs.formatLocale ?? 'en',
										{
											dateStyle: 'medium'
										}
									)
								})}
							</span>
						</a>
						{#if item.isOwner}
							<UnarchiveGroupButton
								groupId={item.id}
								groupName={item.name}
								onDone={() => groups.refresh()}
							/>
						{/if}
					</li>
				{/each}
			</ul>
		</details>
	{/if}
	{#if groups.scheduled.length > 0}
		<section class="mt-8" aria-labelledby="scheduled-title" data-testid="scheduled-groups">
			<h2 id="scheduled-title" class="mb-1.5 px-1 text-sm font-semibold text-muted-foreground">
				{m('GroupDeletion.pendingTitle')}
			</h2>
			<ul class="divide-y rounded-xl border bg-card">
				{#each groups.scheduled as item (item.id)}
					<li class="flex min-h-14 items-center gap-3 px-4 py-2.5">
						<a href={`/groups/${item.id}/expenses`} class="min-w-0 flex-1">
							<span class="block truncate font-medium">{item.name}</span>
							<span class="block text-sm text-muted-foreground">
								{canRestore(item.deleteAt)
									? m('GroupDeletion.pendingRow', {
											date: formatDateOnly(
												deletionDay(item.deleteAt),
												formatPrefs.formatLocale ?? 'en',
												{
													dateStyle: 'medium'
												}
											)
										})
									: m('GroupDeletion.pastRow')}
							</span>
						</a>
						{#if item.isOwner && canRestore(item.deleteAt)}
							<RestoreGroupButton
								groupId={item.id}
								groupName={item.name}
								onRestored={() => groups.refresh()}
							/>
						{/if}
					</li>
				{/each}
			</ul>
		</section>
	{/if}
{/if}

<ConfirmDialog
	bind:open={leaveOpen}
	title={leaving ? m('GroupsPage.leaveTitle', { name: leaving.name }) : ''}
	description={m('GroupsPage.leaveDescription')}
	confirmLabel={m('GroupsPage.leaveConfirm')}
	onConfirm={confirmLeave}
/>
