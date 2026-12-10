<script lang="ts">
	import type { Snippet } from 'svelte';
	import { Copy, Ellipsis, LogOut, Star } from '@lucide/svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import { connectivity } from '#lib/connectivity/connectivity.svelte.js';
	import { formatDateOnly } from '#lib/format.js';
	import { formatPrefs } from '#lib/format-prefs.svelte.js';
	import type { GroupCard } from '#lib/groups/group-list.js';
	import { cn } from '#lib/utils.js';

	/**
	 * One group of the groups list: a link to the group, its star and its menu. The star and the
	 * menu are siblings of the link, never inside it. `balance` is the slot the global balance
	 * card (bananasplit#38) fills with the user's balance in this group.
	 */
	let {
		card,
		onToggleFavorite,
		onCopyInvite,
		onLeave,
		balance
	}: {
		card: GroupCard;
		onToggleFavorite: () => void;
		onCopyInvite: () => void;
		onLeave: () => void;
		balance?: Snippet;
	} = $props();

	const t = {
		people: (n: number) => (n === 1 ? '1 person' : `${n} people`),
		lastExpense: (date: string) => `Last expense ${date}`,
		noExpenses: 'No expenses yet',
		favorite: (name: string) => `Add ${name} to favorites`,
		unfavorite: (name: string) => `Remove ${name} from favorites`,
		menu: (name: string) => `Actions for ${name}`,
		copyInvite: 'Copy invite link',
		leave: 'Leave group',
		leaveOffline: 'Leaving a group needs a connection.'
	};

	const lastExpense = $derived(
		card.lastExpenseDate
			? t.lastExpense(
					formatDateOnly(card.lastExpenseDate, formatPrefs.formatLocale ?? 'en', {
						dateStyle: 'medium'
					})
				)
			: t.noExpenses
	);
	const offline = $derived(!connectivity.online);
</script>

<li class="flex min-h-16 items-center gap-1 pr-2 pl-1">
	<Button
		variant="ghost"
		size="icon"
		onclick={onToggleFavorite}
		aria-pressed={card.favorite}
		aria-label={card.favorite ? t.unfavorite(card.name) : t.favorite(card.name)}
	>
		<Star class={cn(card.favorite && 'fill-current')} />
	</Button>

	<a
		href="/groups/{card.id}"
		class="flex min-w-0 flex-1 items-center gap-3 rounded-md py-2.5 pl-1 outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
	>
		<div class="min-w-0 flex-1">
			<p class="truncate font-medium">{card.name}</p>
			<p class="truncate text-sm text-muted-foreground">
				{t.people(card.participantCount)} · {lastExpense}
			</p>
		</div>
		{@render balance?.()}
	</a>

	<DropdownMenu.DropdownMenu>
		<DropdownMenu.DropdownMenuTrigger>
			{#snippet child({ props })}
				<Button {...props} variant="ghost" size="icon" aria-label={t.menu(card.name)}>
					<Ellipsis />
				</Button>
			{/snippet}
		</DropdownMenu.DropdownMenuTrigger>
		<DropdownMenu.DropdownMenuContent align="end" class="w-52">
			<DropdownMenu.DropdownMenuItem onSelect={onCopyInvite} disabled={!card.inviteKey}>
				<Copy />
				{t.copyInvite}
			</DropdownMenu.DropdownMenuItem>
			<DropdownMenu.DropdownMenuSeparator />
			<DropdownMenu.DropdownMenuItem
				variant="destructive"
				onSelect={onLeave}
				disabled={offline}
				title={offline ? t.leaveOffline : undefined}
			>
				<LogOut />
				{t.leave}
			</DropdownMenu.DropdownMenuItem>
		</DropdownMenu.DropdownMenuContent>
	</DropdownMenu.DropdownMenu>
</li>
