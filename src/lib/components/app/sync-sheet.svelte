<script lang="ts">
	import { CircleAlert, CloudOff, RefreshCw } from '@lucide/svelte';
	import { formatAgo } from '#lib/format.js';
	import type { PendingChange } from '#lib/pending-changes.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Sheet from '#lib/components/ui/sheet/index.js';
	import ConfirmDialog from './confirm-dialog.svelte';
	import StatusChip from './status-chip.svelte';

	/**
	 * What is waiting to sync and when the device last heard from the server. Controlled by the
	 * parent, so the same sheet serves the navbar and the style guide.
	 */
	let {
		open = $bindable(false),
		online,
		syncing,
		lastSyncedAt,
		now,
		locale,
		items,
		needsReauth = false,
		onSyncNow,
		onSignIn,
		onRetry,
		onDiscard,
		onResolve
	}: {
		open?: boolean;
		online: boolean;
		syncing: boolean;
		lastSyncedAt: number | null;
		now: number;
		locale: string | undefined;
		items: readonly PendingChange[];
		needsReauth?: boolean;
		onSyncNow?: () => void;
		onSignIn?: () => void;
		onRetry?: (item: PendingChange) => void;
		onDiscard?: (item: PendingChange) => void | Promise<void>;
		onResolve?: (item: PendingChange) => void;
	} = $props();

	const t = {
		title: 'Sync status',
		description: 'Changes made on this device are kept here until the server has them.',
		online: 'Connected',
		offline: "You're offline. Changes are saved on this device and sync when you're back online.",
		reauth: 'Sign in again to sync your changes.',
		signIn: 'Sign in',
		lastSynced: 'Last synced',
		never: 'Not yet',
		waiting: 'Waiting to sync',
		nothing: 'Nothing is waiting. Everything on this device is on the server.',
		syncNow: 'Sync now',
		syncing: 'Syncing…',
		retryNow: 'Retry now',
		discard: 'Discard',
		resolve: 'Resolve',
		fix: 'Fix in form',
		willRetry: 'Will try again.',
		discardTitle: 'Discard this change?',
		discardDescription: (label: string) =>
			`“${label}” will be removed from this device and never reach the server.`
	};

	const mode = $derived(
		needsReauth ? 'reauth' : !online ? 'offline' : syncing ? 'syncing' : 'online'
	);

	let discarding = $state<PendingChange | null>(null);
	let discardOpen = $state(false);

	const chip = (item: PendingChange) =>
		item.state === 'failed' ? 'failed' : item.state === 'conflict' ? 'conflict' : 'pending';
	const editHref = (item: PendingChange) =>
		`/groups/${item.groupId}/expenses/${item.expenseId}/edit`;
</script>

<Sheet.Root bind:open>
	<Sheet.Content side="right">
		<Sheet.Header>
			<Sheet.Title>{t.title}</Sheet.Title>
			<Sheet.Description>{t.description}</Sheet.Description>
		</Sheet.Header>

		<div class="flex flex-col gap-4 overflow-y-auto px-4 pb-4">
			<div class="flex items-start gap-2 text-sm" data-testid="sync-state" data-state={mode}>
				{#if mode === 'offline'}
					<CloudOff class="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
					<p>{t.offline}</p>
				{:else if mode === 'reauth'}
					<CircleAlert class="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
					<div class="flex flex-col items-start gap-2">
						<p>{t.reauth}</p>
						<Button size="sm" onclick={onSignIn}>{t.signIn}</Button>
					</div>
				{:else}
					<RefreshCw
						class="mt-0.5 size-4 shrink-0 text-muted-foreground {mode === 'syncing'
							? 'animate-spin'
							: ''}"
						aria-hidden="true"
					/>
					<p>{mode === 'syncing' ? t.syncing : t.online}</p>
				{/if}
			</div>

			<p class="text-sm text-muted-foreground">
				{t.lastSynced}:
				<span class="text-foreground" data-testid="last-synced">
					{lastSyncedAt === null ? t.never : formatAgo(lastSyncedAt, now, locale ?? 'en')}
				</span>
			</p>

			<section aria-labelledby="pending-heading" class="flex flex-col gap-2">
				<h3 id="pending-heading" class="text-sm font-semibold">
					{t.waiting}
					{#if items.length}<span class="font-normal text-muted-foreground">
							({items.length})
						</span>{/if}
				</h3>
				{#if items.length === 0}
					<p class="text-sm text-muted-foreground">{t.nothing}</p>
				{:else}
					<ul class="flex flex-col divide-y rounded-lg border" data-testid="pending-list">
						{#each items as item (item.id)}
							<li class="flex flex-col gap-1.5 p-3 text-sm" data-state={item.state}>
								<div class="flex items-center justify-between gap-2">
									<span class="min-w-0 truncate font-medium">{item.label}</span>
									<StatusChip status={chip(item)} />
								</div>
								{#if item.group}<span class="text-muted-foreground">{item.group}</span>{/if}
								{#if item.error}
									<span
										class={item.state === 'pending' ? 'text-muted-foreground' : 'text-destructive'}
									>
										{item.error}{item.state === 'pending' ? ` ${t.willRetry}` : ''}
									</span>
								{/if}
								<div class="flex flex-wrap gap-2 pt-1">
									{#if item.state === 'conflict' && onResolve}
										<Button size="sm" onclick={() => onResolve?.(item)}>{t.resolve}</Button>
									{/if}
									{#if item.state === 'failed' && item.failure === 'invalid' && item.groupId && item.expenseId}
										<Button
											size="sm"
											href={editHref(item)}
											onclick={() => (open = false)}
											data-testid="fix-op"
										>
											{t.fix}
										</Button>
									{/if}
									{#if (item.state === 'failed' || (item.state === 'pending' && item.error)) && onRetry}
										<Button
											size="sm"
											variant="outline"
											disabled={!online || needsReauth}
											onclick={() => onRetry?.(item)}
										>
											{t.retryNow}
										</Button>
									{/if}
									{#if onDiscard && item.state !== 'conflict'}
										<Button
											size="sm"
											variant="ghost"
											onclick={() => {
												discarding = item;
												discardOpen = true;
											}}
										>
											{t.discard}
										</Button>
									{/if}
								</div>
							</li>
						{/each}
					</ul>
				{/if}
			</section>

			{#if onSyncNow}
				<Button variant="outline" disabled={!online || syncing || needsReauth} onclick={onSyncNow}>
					{t.syncNow}
				</Button>
			{/if}
		</div>
	</Sheet.Content>
</Sheet.Root>

<ConfirmDialog
	bind:open={discardOpen}
	title={t.discardTitle}
	description={discarding ? t.discardDescription(discarding.label) : ''}
	confirmLabel={t.discard}
	onConfirm={() => (discarding ? onDiscard?.(discarding) : undefined)}
/>
