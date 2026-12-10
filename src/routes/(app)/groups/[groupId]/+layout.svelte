<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { TriangleAlert, WifiOff } from '@lucide/svelte';
	import { auth } from '#lib/auth.svelte.js';
	import EmptyState from '#lib/components/app/empty-state.svelte';
	import PageHeader from '#lib/components/app/page-header.svelte';
	import Shimmer from '#lib/components/app/shimmer.svelte';
	import ChooseParticipantDialog from '#lib/components/groups/choose-participant-dialog.svelte';
	import GroupTabs from '#lib/components/groups/group-tabs.svelte';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { formatDateOnly } from '#lib/format.js';
	import { formatPrefs } from '#lib/format-prefs.svelte.js';
	import { GroupContext, setGroupContext } from '#lib/groups/group-context.svelte.js';
	import { activeTab, shellState } from '#lib/groups/shell.js';
	import { repo } from '#lib/repo/index.js';
	import { GROUP_PARTICIPANTS } from '#lib/rules.js';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();

	const t = {
		loading: 'Loading group',
		unavailableTitle: "This group isn't available right now",
		unavailable:
			"It isn't on this device yet and the server can't be reached. Open it once while you're online and it will be here next time.",
		retry: 'Try again',
		deleting: (date: string) => `This group is scheduled for deletion on ${date}.`,
		sections: 'Group sections'
	};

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
			mirrorReady: store.ready,
			syncStatus: store.sync.status,
			lastSyncedAt: store.sync.lastSyncedAt
		})
	);

	$effect(() => {
		if (state === 'missing') void goto('/404', { replaceState: true });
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

	const group = $derived(store.group);
	const subtitle = $derived(
		group
			? group.currency_code
				? `${group.currency_code} (${group.currency})`
				: group.currency
			: ''
	);
	const deletionDate = $derived(
		group?.delete_at
			? formatDateOnly(group.delete_at.slice(0, 10), formatPrefs.formatLocale ?? 'en', {
					dateStyle: 'medium'
				})
			: null
	);
	const unlinked = $derived(store.participants.filter((p) => p.user === ''));
	const needsParticipant = $derived(
		state === 'ready' &&
			auth.user !== null &&
			store.participants.length > 0 &&
			context.activeParticipant === undefined
	);
</script>

<svelte:head>
	<title>{group ? `${group.name} · bananasplit` : 'Group · bananasplit'}</title>
</svelte:head>

{#if state === 'ready' && group}
	<PageHeader title={group.name} description={subtitle} back="/groups" />

	{#if deletionDate}
		<Alert.Root variant="destructive" class="mb-4">
			<TriangleAlert />
			<Alert.Description>{t.deleting(deletionDate)}</Alert.Description>
		</Alert.Root>
	{/if}

	<GroupTabs {groupId} active={activeTab(page.url.pathname, groupId)} />

	{@render children()}

	{#if needsParticipant}
		<ChooseParticipantDialog
			groupName={group.name}
			inviteKey={group.invite_key}
			candidates={unlinked}
			canAdd={store.participants.length < GROUP_PARTICIPANTS.max}
			onLinked={() => store.refresh()}
		/>
	{/if}
{:else if state === 'unavailable'}
	<EmptyState title={t.unavailableTitle} description={t.unavailable} icon={WifiOff}>
		<Button variant="outline" onclick={() => void store.refresh()}>{t.retry}</Button>
	</EmptyState>
{:else}
	<Shimmer rows={4} class="h-14" />
{/if}
