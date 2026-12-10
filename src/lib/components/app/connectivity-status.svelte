<script lang="ts">
	import { CloudCheck, CloudOff } from '@lucide/svelte';
	import { auth } from '#lib/auth.svelte.js';
	import { connectivity } from '#lib/connectivity/connectivity.svelte.js';
	import { formatPrefs } from '#lib/format-prefs.svelte.js';
	import { pendingChanges, unsyncedChanges } from '#lib/pending-changes.svelte.js';
	import { repo } from '#lib/repo/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import SyncSheet from './sync-sheet.svelte';

	let open = $state(false);
	let now = $state(Date.now());

	// The sheet's "5 minutes ago" is only as fresh as this clock.
	$effect(() => {
		if (!open) return;
		now = Date.now();
		const timer = setInterval(() => (now = Date.now()), 15_000);
		return () => clearInterval(timer);
	});

	const count = $derived(pendingChanges.count);
	const mode = $derived(
		!connectivity.online ? 'offline' : repo.syncing ? 'syncing' : count > 0 ? 'waiting' : 'idle'
	);
	const label = $derived(
		mode === 'offline'
			? count > 0
				? `Offline, ${unsyncedChanges(count)}`
				: 'Offline'
			: mode === 'syncing'
				? 'Syncing'
				: mode === 'waiting'
					? `${count} ${count === 1 ? 'change' : 'changes'} waiting`
					: 'Synced'
	);
	// Only the states that need attention spell the state out; "all fine" is a quiet icon.
	const showText = $derived(mode !== 'idle');
</script>

<Button
	variant="ghost"
	size={showText ? 'sm' : 'icon'}
	aria-label={`Sync status: ${label}`}
	data-testid="connectivity-status"
	data-mode={mode}
	onclick={() => (open = true)}
>
	{#if mode === 'offline'}
		<CloudOff class="text-warning" aria-hidden="true" />
	{:else if mode === 'syncing'}
		<Spinner />
	{:else if mode === 'waiting'}
		<span class="size-2 rounded-full bg-pending" aria-hidden="true"></span>
	{:else}
		<CloudCheck class="text-muted-foreground" aria-hidden="true" />
	{/if}
	{#if showText}<span class="hidden text-xs sm:inline">{label}</span>{/if}
</Button>

<SyncSheet
	bind:open
	online={connectivity.online}
	syncing={repo.syncing}
	lastSyncedAt={repo.lastSyncedAt}
	{now}
	locale={formatPrefs.formatLocale}
	items={pendingChanges.items}
	needsReauth={auth.needsReauth}
	onSyncNow={() => void repo.refreshAll()}
	onSignIn={() => {
		open = false;
		auth.reauthPrompt = true;
	}}
/>
