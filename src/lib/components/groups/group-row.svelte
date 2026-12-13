<script lang="ts">
	import { m } from '#lib/i18n/index.svelte.js';
	import { Copy, Ellipsis, LogOut, Star } from '@lucide/svelte';
	import Money from '#lib/components/app/money.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import { connectivity } from '#lib/connectivity/connectivity.svelte.js';
	import { formatDateOnly } from '#lib/format.js';
	import { formatPrefs } from '#lib/format-prefs.svelte.js';
	import type { GroupCard } from '#lib/groups/group-list.js';
	import { cn } from '#lib/utils.js';

	/**
	 * One group of the groups list: a link to the group, its star and its menu. The star and the
	 * menu are siblings of the link, never inside it. The card's balance sits after the name: the
	 * amount in the group's currency with a word for the direction, so colour is never the only signal.
	 */
	let {
		card,
		onToggleFavorite,
		onCopyInvite,
		onLeave
	}: {
		card: GroupCard;
		onToggleFavorite: () => void;
		onCopyInvite: () => void;
		onLeave: () => void;
	} = $props();

	const lastExpense = $derived(
		card.lastExpenseDate
			? m('GroupRow.lastExpense', {
					date: formatDateOnly(card.lastExpenseDate, formatPrefs.formatLocale ?? 'en', {
						dateStyle: 'medium'
					})
				})
			: m('GroupRow.noExpenses')
	);
	const offline = $derived(!connectivity.online);
</script>

<li class="flex min-h-16 items-center gap-1 ps-1 pe-2">
	<Button
		variant="ghost"
		size="icon"
		onclick={onToggleFavorite}
		aria-pressed={card.favorite}
		aria-label={card.favorite
			? m('GroupRow.unfavorite', { name: card.name })
			: m('GroupRow.favorite', { name: card.name })}
	>
		<Star class={cn(card.favorite && 'fill-current')} />
	</Button>

	<a
		href="/groups/{card.id}"
		class="flex min-w-0 flex-1 items-center gap-3 rounded-md py-2.5 ps-1 outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
	>
		<div class="min-w-0 flex-1">
			<p class="truncate font-medium">{card.name}</p>
			<p class="truncate text-sm text-muted-foreground">
				{m('GroupRow.people', { n: card.participantCount })} · {lastExpense}
			</p>
		</div>
		{#if card.balance}
			<div class="shrink-0 text-end" data-testid="group-balance">
				{#if card.balance.amount === 0}
					<p class="text-sm text-muted-foreground">{m('GroupRow.settled')}</p>
				{:else}
					<Money amount={card.balance.amount} currency={card.balance.currency} bold colored />
					<p class="text-xs text-muted-foreground">
						{card.balance.amount > 0 ? m('GroupRow.owedToYou') : m('GroupRow.youOwe')}
					</p>
				{/if}
			</div>
		{/if}
	</a>

	<DropdownMenu.DropdownMenu>
		<DropdownMenu.DropdownMenuTrigger>
			{#snippet child({ props })}
				<Button
					{...props}
					variant="ghost"
					size="icon"
					aria-label={m('GroupRow.menu', { name: card.name })}
				>
					<Ellipsis />
				</Button>
			{/snippet}
		</DropdownMenu.DropdownMenuTrigger>
		<DropdownMenu.DropdownMenuContent align="end" class="w-52">
			<DropdownMenu.DropdownMenuItem onSelect={onCopyInvite} disabled={!card.inviteKey}>
				<Copy />
				{m('GroupRow.copyInvite')}
			</DropdownMenu.DropdownMenuItem>
			<DropdownMenu.DropdownMenuSeparator />
			<DropdownMenu.DropdownMenuItem
				variant="destructive"
				onSelect={onLeave}
				disabled={offline}
				title={offline ? m('GroupRow.leaveOffline') : undefined}
			>
				<LogOut />
				{m('GroupRow.leave')}
			</DropdownMenu.DropdownMenuItem>
		</DropdownMenu.DropdownMenuContent>
	</DropdownMenu.DropdownMenu>
</li>
