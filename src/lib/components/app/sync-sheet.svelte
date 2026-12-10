<script lang="ts">
	import { CircleAlert, CloudOff, RefreshCw } from '@lucide/svelte';
	import { formatAgo } from '#lib/format.js';
	import type { PendingChange } from '#lib/pending-changes.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Sheet from '#lib/components/ui/sheet/index.js';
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
		onSignIn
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
		failed: 'Needs attention',
		syncNow: 'Sync now',
		syncing: 'Syncing…'
	};

	const state = $derived(
		needsReauth ? 'reauth' : !online ? 'offline' : syncing ? 'syncing' : 'online'
	);
</script>

<Sheet.Root bind:open>
	<Sheet.Content side="right">
		<Sheet.Header>
			<Sheet.Title>{t.title}</Sheet.Title>
			<Sheet.Description>{t.description}</Sheet.Description>
		</Sheet.Header>

		<div class="flex flex-col gap-4 px-4 pb-4">
			<div class="flex items-start gap-2 text-sm" data-testid="sync-state" data-state={state}>
				{#if state === 'offline'}
					<CloudOff class="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
					<p>{t.offline}</p>
				{:else if state === 'reauth'}
					<CircleAlert class="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
					<div class="flex flex-col items-start gap-2">
						<p>{t.reauth}</p>
						<Button size="sm" onclick={onSignIn}>{t.signIn}</Button>
					</div>
				{:else}
					<RefreshCw
						class="mt-0.5 size-4 shrink-0 text-muted-foreground {state === 'syncing'
							? 'animate-spin'
							: ''}"
						aria-hidden="true"
					/>
					<p>{state === 'syncing' ? t.syncing : t.online}</p>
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
							<li class="flex flex-col gap-1 p-3 text-sm">
								<div class="flex items-center justify-between gap-2">
									<span class="min-w-0 truncate font-medium">{item.label}</span>
									{#if item.state === 'failed'}
										<StatusChip status="ended" label={t.failed} class="text-destructive" />
									{:else}
										<StatusChip status="pending" />
									{/if}
								</div>
								{#if item.group}<span class="text-muted-foreground">{item.group}</span>{/if}
								{#if item.error}<span class="text-destructive">{item.error}</span>{/if}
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
