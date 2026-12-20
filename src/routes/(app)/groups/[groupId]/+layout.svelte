<script lang="ts">
	import { m } from '#lib/i18n/index.svelte.js';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { Archive, TriangleAlert, WifiOff } from '@lucide/svelte';
	import { untrack } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { auth } from '#lib/auth.svelte.js';
	import EmptyState from '#lib/components/app/empty-state.svelte';
	import PageHeader from '#lib/components/app/page-header.svelte';
	import Shimmer from '#lib/components/app/shimmer.svelte';
	import ChooseParticipantDialog from '#lib/components/groups/choose-participant-dialog.svelte';
	import GroupTabs from '#lib/components/groups/group-tabs.svelte';
	import UnarchiveGroupButton from '#lib/components/groups/unarchive-group-button.svelte';
	import RestoreGroupButton from '#lib/components/groups/restore-group-button.svelte';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { canRestore } from '#lib/groups/deletion.js';
	import { formatPrefs } from '#lib/format-prefs.svelte.js';
	import { GroupContext, setGroupContext } from '#lib/groups/group-context.svelte.js';
	import { buildActivityEntries, activitySentence } from '#lib/groups/activity-view.js';
	import { rememberGroup } from '#lib/groups/last-group.js';
	import { closePrompt, promptClosed } from '#lib/groups/participant-prompt.svelte.js';
	import { activeTab, isGroupRoot, shellState, tabPath } from '#lib/groups/shell.js';
	import { liveNotices } from '#lib/live-notices.svelte.js';
	import type { ActivityRow } from '#lib/db/types.js';
	import { repo } from '#lib/repo/index.js';
	import { GROUP_PARTICIPANTS } from '#lib/rules.js';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();

	const groupId = $derived(page.params.groupId ?? '');
	const store = $derived(repo.group(groupId));
	const context = new GroupContext(
		() => store,
		() => auth.user?.id
	);
	setGroupContext(context);

	const state = $derived(
		shellState({
			hasGroup: store.group !== undefined,
			groupSynced: store.synced,
			mirrorReady: store.ready,
			syncStatus: store.sync.status,
			lastSyncedAt: store.sync.lastSyncedAt
		})
	);

	$effect(() => {
		if (auth.user && store.group) rememberGroup(auth.user.id, groupId);
	});

	// The view trails a finished sync by a moment, so "missing" is confirmed against the mirror.
	$effect(() => {
		if (state !== 'missing') return;
		let current = true;
		void store.isInMirror().then((found) => {
			if (current && !found) void goto('/404', { replaceState: true });
		});
		return () => {
			current = false;
		};
	});

	// A sync another tab is running answers "skipped" here, so ask again until one lands.
	$effect(() => {
		const waiting =
			state === 'loading' &&
			store.ready &&
			store.sync.status === 'idle' &&
			store.sync.lastSyncedAt === null;
		if (!waiting) return;
		const timer = setTimeout(() => void store.refresh(), 500);
		return () => clearTimeout(timer);
	});

	// The group on screen follows what other people do in it (bananasplit#44).
	$effect(() => {
		const id = groupId;
		if (!id) return;
		return untrack(() => {
			const watched = repo.group(id);
			const announce = (activity: ActivityRow) => {
				if (!liveNotices.enabled) return;
				const [entry] = buildActivityEntries({
					activities: [activity],
					participants: watched.participants,
					expenses: watched.allExpenses,
					series: watched.series
				});
				toast(
					activitySentence(entry, formatPrefs.dateFormat)
						.map((part) => part.text)
						.join('')
				);
			};
			return repo.watchGroup(id, announce);
		});
	});

	const group = $derived(store.group);
	const deletionDate = $derived(
		group?.delete_at ? formatPrefs.longDate(group.delete_at.slice(0, 10)) : null
	);
	const restorable = $derived(
		group !== undefined && group.owner === auth.user?.id && canRestore(group.delete_at)
	);
	const unarchivable = $derived(
		group !== undefined && group.owner === auth.user?.id && context.archived && !context.readOnly
	);
	// Pages inside a tab, like the expense form, link the group name back to the group.
	const root = $derived(isGroupRoot(page.url.pathname, groupId));
	const creating = $derived(page.url.pathname.endsWith('/expenses/create'));
	const unlinked = $derived(store.participants.filter((p) => p.user === ''));
	const needsParticipant = $derived(
		state === 'ready' &&
			auth.user !== null &&
			store.participants.length > 0 &&
			context.activeParticipant === undefined &&
			!promptClosed(auth.user.id, groupId)
	);
</script>

<svelte:head>
	<title>{group ? m('GroupLayout.title', { name: group.name }) : m('GroupLayout.untitled')}</title>
</svelte:head>

{#if state === 'ready' && group}
	<PageHeader
		title={group.name}
		titleHref={root ? undefined : tabPath(groupId, 'expenses')}
		back={root ? '/groups' : undefined}
	/>

	{#if deletionDate}
		<Alert.Root variant="destructive" class="mb-4">
			<TriangleAlert />
			<Alert.Description class="flex flex-wrap items-center gap-x-4 gap-y-2">
				<span>{m('GroupsLayout.deleting', { date: deletionDate })}</span>
				{#if restorable}
					<RestoreGroupButton
						groupId={group.id}
						groupName={group.name}
						onRestored={() => store.refresh()}
					/>
				{/if}
			</Alert.Description>
		</Alert.Root>
	{/if}

	{#if context.archived && !deletionDate}
		<Alert.Root class="mb-4" data-testid="archived-banner">
			<Archive />
			<Alert.Description class="flex flex-wrap items-center gap-x-4 gap-y-2">
				<span>{m('GroupArchive.banner')}</span>
				{#if unarchivable}
					<UnarchiveGroupButton
						groupId={group.id}
						groupName={group.name}
						onDone={() => store.refresh()}
					/>
				{/if}
			</Alert.Description>
		</Alert.Root>
	{/if}

	<GroupTabs {groupId} active={activeTab(page.url.pathname, groupId)} />

	{#if context.readOnly && creating}
		<EmptyState
			title={m('GroupDeletion.readOnlyTitle')}
			description={m('GroupDeletion.readOnlyDescription')}
			icon={TriangleAlert}
		>
			<Button variant="outline" href={`/groups/${group.id}/expenses`}>
				{m('GroupDeletion.backToExpenses')}
			</Button>
		</EmptyState>
	{:else}
		{@render children()}
	{/if}

	{#if needsParticipant}
		<ChooseParticipantDialog
			groupName={group.name}
			inviteKey={group.invite_key}
			candidates={unlinked}
			canAdd={store.participants.length < GROUP_PARTICIPANTS.max}
			onLinked={() => store.refresh()}
			onClose={() => {
				if (auth.user) closePrompt(auth.user.id, groupId);
			}}
		/>
	{/if}
{:else if state === 'unavailable'}
	<EmptyState
		title={m('GroupsLayout.unavailableTitle')}
		description={m('GroupsLayout.unavailable')}
		icon={WifiOff}
	>
		<Button variant="outline" onclick={() => void store.refresh()}>{m('Errors.retry')}</Button>
	</EmptyState>
{:else}
	<Shimmer rows={4} class="h-14" />
{/if}
