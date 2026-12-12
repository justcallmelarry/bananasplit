<script lang="ts">
	import { i18n, m } from '#lib/i18n/index.svelte.js';
	import { CircleAlert, CloudOff, RefreshCw } from '@lucide/svelte';
	import { getCurrency } from '#lib/currency.js';
	import { formatAgo } from '#lib/format.js';
	import { formatPrefs } from '#lib/format-prefs.svelte.js';
	import { formatMoney, formatRateInput } from '#lib/money.js';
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
		items,
		needsReauth = false,
		onSyncNow,
		onSignIn,
		onRetry,
		onDiscard,
		onResolve,
		onAnswerRate
	}: {
		open?: boolean;
		online: boolean;
		syncing: boolean;
		lastSyncedAt: number | null;
		now: number;
		items: readonly PendingChange[];
		needsReauth?: boolean;
		onSyncNow?: () => void;
		onSignIn?: () => void;
		onRetry?: (item: PendingChange) => void;
		onDiscard?: (item: PendingChange) => void | Promise<void>;
		onResolve?: (item: PendingChange) => void;
		onAnswerRate?: (item: PendingChange, answer: 'use' | 'keep') => void | Promise<void>;
	} = $props();

	const mode = $derived(
		needsReauth ? 'reauth' : !online ? 'offline' : syncing ? 'syncing' : 'online'
	);

	let discarding = $state<PendingChange | null>(null);
	let discardOpen = $state(false);

	const chip = (item: PendingChange) =>
		item.state === 'failed' ? 'failed' : item.state === 'conflict' ? 'conflict' : 'pending';
	const money = (amount: number, code: string) =>
		formatMoney(amount, getCurrency(code), formatPrefs.moneyOptions);
	const rate = (value: number) => formatRateInput(value, formatPrefs.formatLocale);
	const editHref = (item: PendingChange) =>
		`/groups/${item.groupId}/expenses/${item.expenseId}/edit`;
</script>

<Sheet.Root bind:open>
	<Sheet.Content side="right">
		<Sheet.Header>
			<Sheet.Title>{m('SyncSheet.title')}</Sheet.Title>
			<Sheet.Description>{m('SyncSheet.description')}</Sheet.Description>
		</Sheet.Header>

		<div class="flex flex-col gap-4 overflow-y-auto px-4 pb-4">
			<div class="flex items-start gap-2 text-sm" data-testid="sync-state" data-state={mode}>
				{#if mode === 'offline'}
					<CloudOff class="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
					<p>{m('SyncSheet.offline')}</p>
				{:else if mode === 'reauth'}
					<CircleAlert class="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
					<div class="flex flex-col items-start gap-2">
						<p>{m('SyncSheet.reauth')}</p>
						<Button size="sm" onclick={onSignIn}>{m('SyncSheet.signIn')}</Button>
					</div>
				{:else}
					<RefreshCw
						class="mt-0.5 size-4 shrink-0 text-muted-foreground {mode === 'syncing'
							? 'animate-spin'
							: ''}"
						aria-hidden="true"
					/>
					<p>{mode === 'syncing' ? m('SyncSheet.syncing') : m('SyncSheet.online')}</p>
				{/if}
			</div>

			<p class="text-sm text-muted-foreground">
				{m('SyncSheet.lastSynced')}:
				<span class="text-foreground" data-testid="last-synced">
					{lastSyncedAt === null ? m('SyncSheet.never') : formatAgo(lastSyncedAt, now, i18n.locale)}
				</span>
			</p>

			<section aria-labelledby="pending-heading" class="flex flex-col gap-2">
				<h3 id="pending-heading" class="text-sm font-semibold">
					{m('SyncSheet.waiting')}
					{#if items.length}<span class="font-normal text-muted-foreground">
							({items.length})
						</span>{/if}
				</h3>
				{#if items.length === 0}
					<p class="text-sm text-muted-foreground">{m('SyncSheet.nothing')}</p>
				{:else}
					<ul class="flex flex-col divide-y rounded-lg border" data-testid="pending-list">
						{#each items as item (item.id)}
							<li class="flex flex-col gap-1.5 p-3 text-sm" data-state={item.state}>
								<div class="flex items-center justify-between gap-2">
									<span class="min-w-0 truncate font-medium">{item.label}</span>
									<StatusChip status={chip(item)} />
								</div>
								{#if item.group}<span class="text-muted-foreground">{item.group}</span>{/if}
								{#if item.rateSource === 'cached' || item.rateSource === 'manual'}
									<span class="text-muted-foreground" data-testid="rate-source">
										{m(`SyncSheet.rate.${item.rateSource}`)}
									</span>
								{/if}
								{#if item.rateOffer}
									{@const offer = item.rateOffer}
									<div class="flex flex-col gap-1" data-testid="rate-offer">
										<p>
											{m('SyncSheet.rateOffer.text', {
												base: offer.base,
												quote: offer.quote,
												rate: rate(offer.rate),
												current: rate(offer.current),
												before: money(offer.before, offer.currency),
												after: money(offer.after, offer.currency)
											})}
										</p>
										{#if offer.scaledShares}
											<p class="text-muted-foreground">{m('SyncSheet.rateOffer.scaled')}</p>
										{/if}
										<p class="text-muted-foreground">{m('SyncSheet.rateOffer.held')}</p>
									</div>
								{/if}
								{#if item.error}
									<span
										class={item.state === 'pending' ? 'text-muted-foreground' : 'text-destructive'}
									>
										{item.error}{item.state === 'pending' ? ` ${m('SyncSheet.willRetry')}` : ''}
									</span>
								{/if}
								<div class="flex flex-wrap gap-2 pt-1">
									{#if item.rateOffer && onAnswerRate}
										<Button size="sm" onclick={() => onAnswerRate?.(item, 'use')}>
											{m('SyncSheet.rateOffer.use')}
										</Button>
										<Button
											size="sm"
											variant="outline"
											onclick={() => onAnswerRate?.(item, 'keep')}
										>
											{m('SyncSheet.rateOffer.keep')}
										</Button>
									{/if}
									{#if item.state === 'conflict' && onResolve}
										<Button size="sm" onclick={() => onResolve?.(item)}>
											{m('SyncSheet.resolve')}
										</Button>
									{/if}
									{#if item.state === 'failed' && item.failure === 'invalid' && item.groupId && item.expenseId}
										<Button
											size="sm"
											href={editHref(item)}
											onclick={() => (open = false)}
											data-testid="fix-op"
										>
											{m('SyncSheet.fix')}
										</Button>
									{/if}
									{#if (item.state === 'failed' || (item.state === 'pending' && item.error)) && onRetry}
										<Button
											size="sm"
											variant="outline"
											disabled={!online || needsReauth}
											onclick={() => onRetry?.(item)}
										>
											{m('SyncSheet.retryNow')}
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
											{m('SyncSheet.discard')}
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
					{m('SyncSheet.syncNow')}
				</Button>
			{/if}
		</div>
	</Sheet.Content>
</Sheet.Root>

<ConfirmDialog
	bind:open={discardOpen}
	title={m('SyncSheet.discardTitle')}
	description={discarding ? m('SyncSheet.discardDescription', { label: discarding.label }) : ''}
	confirmLabel={m('SyncSheet.discard')}
	onConfirm={() => (discarding ? onDiscard?.(discarding) : undefined)}
/>
