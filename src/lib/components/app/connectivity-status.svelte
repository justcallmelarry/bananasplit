<script lang="ts">
	import { categoryLabel } from '#lib/groups/category-names.js';
	import { expenseEditPath } from '#lib/groups/shell.js';
	import { m } from '#lib/i18n/index.svelte.js';
	import { CloudCheck, CloudOff } from '@lucide/svelte';
	import { auth } from '#lib/auth.svelte.js';
	import { connectivity } from '#lib/connectivity/connectivity.svelte.js';
	import { pendingChanges, unsyncedChanges } from '#lib/pending-changes.svelte.js';
	import { repo } from '#lib/repo/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import { getCurrencyFromGroup } from '#lib/currency.js';
	import { formatPrefs as prefs } from '#lib/format-prefs.svelte.js';
	import type { PendingChange } from '#lib/pending-changes.svelte.js';
	import ConflictDialog from './conflict-dialog.svelte';
	import SyncSheet from './sync-sheet.svelte';

	let open = $state(false);
	let conflictOpen = $state(false);
	let conflictId = $state<string | null>(null);

	const conflictOp = $derived(conflictId ? repo.outbox?.opFor(conflictId) : undefined);
	const conflictStore = $derived(conflictOp ? repo.group(conflictOp.group) : undefined);
	const conflictMine = $derived(conflictStore?.expenses.find((e) => e.id === conflictOp?.expense));
	const conflictLookup = $derived.by(() => {
		const group = conflictStore?.group;
		if (!group) return null;
		return {
			currency: getCurrencyFromGroup(group),
			money: prefs.moneyOptions,
			participants: new Map(conflictStore!.participants.map((p) => [p.id, p.name])),
			categories: new Map(repo.groups.categories.map((c) => [c.id, categoryLabel(c.key, c.name)]))
		};
	});

	function resolve(item: PendingChange) {
		conflictId = item.id;
		conflictOpen = true;
	}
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
				? m('ConnectivityStatus.offlineWithChanges', { changes: unsyncedChanges(count) })
				: m('ConnectivityStatus.offline')
			: mode === 'syncing'
				? m('ConnectivityStatus.syncing')
				: mode === 'waiting'
					? m('ConnectivityStatus.waiting', { count })
					: m('ConnectivityStatus.synced')
	);
	// Only the states that need attention spell the state out; "all fine" is a quiet icon.
	const showText = $derived(mode !== 'idle');
</script>

<Button
	variant="ghost"
	size={showText ? 'sm' : 'icon'}
	aria-label={m('ConnectivityStatus.ariaLabel', { label })}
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
	items={pendingChanges.items}
	needsReauth={auth.needsReauth}
	onSyncNow={() => void repo.refreshAll()}
	onRetry={(item) => void repo.outbox?.retry(item.id)}
	onDiscard={(item) => repo.outbox?.discard(item.id)}
	onResolve={resolve}
	onAnswerRate={(item, answer) => repo.outbox?.answerRate(item.id, answer)}
	onSignIn={() => {
		open = false;
		auth.reauthPrompt = true;
	}}
/>

{#if conflictLookup}
	<ConflictDialog
		bind:open={conflictOpen}
		op={conflictOp}
		mine={conflictMine}
		lookup={conflictLookup}
		editHref={conflictOp ? expenseEditPath(conflictOp.group, conflictOp.expense) : '#'}
		onResolve={(choice) => repo.outbox?.resolve(conflictOp!.opId, choice)}
		onEdit={() => (open = false)}
	/>
{/if}
