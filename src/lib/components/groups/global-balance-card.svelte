<script lang="ts">
	import { m } from '#lib/i18n/index.svelte.js';
	import { ArrowDownLeft, ArrowUpRight, ChevronDown, Equal } from '@lucide/svelte';
	import Money from '#lib/components/app/money.svelte';
	import * as Collapsible from '#lib/components/ui/collapsible/index.js';
	import type { CurrencyBalance } from '#lib/groups/global-balance.js';
	import { tabPath } from '#lib/groups/shell.js';

	/**
	 * What the user owes or is owed across all their groups, one line per currency (never added
	 * across currencies), each opening to the groups behind it. The label and icon carry the
	 * direction as well as the colour.
	 */
	let { balances }: { balances: readonly CurrencyBalance[] } = $props();

	const direction = (total: number) => (total > 0 ? 'owed' : total < 0 ? 'owes' : 'even');
	const label = (total: number) =>
		total > 0
			? m('Groups.GlobalBalance.owedToYou')
			: total < 0
				? m('Groups.GlobalBalance.youOwe')
				: m('Groups.GlobalBalance.even');
</script>

<section
	class="mb-6 rounded-xl border bg-card"
	aria-labelledby="global-balance-title"
	data-testid="global-balance"
>
	<h2 id="global-balance-title" class="px-4 pt-3 text-sm font-semibold text-muted-foreground">
		{m('Groups.GlobalBalance.title')}
	</h2>
	<ul class="divide-y">
		{#each balances as entry (entry.key)}
			<li data-testid="global-balance-currency" data-currency={entry.key}>
				<Collapsible.Root>
					<Collapsible.Trigger
						class="group flex w-full items-center gap-3 px-4 py-3 text-start"
						data-testid="global-balance-toggle"
					>
						{#if direction(entry.total) === 'owed'}
							<ArrowDownLeft class="size-5 shrink-0 text-positive" aria-hidden="true" />
						{:else if direction(entry.total) === 'owes'}
							<ArrowUpRight class="size-5 shrink-0 text-negative" aria-hidden="true" />
						{:else}
							<Equal class="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
						{/if}
						<span class="min-w-0 flex-1">
							<span class="block font-medium">
								{label(entry.total)}
							</span>
							<span class="block text-sm text-muted-foreground">
								{m('Groups.GlobalBalance.groups', { n: entry.groups.length })}
							</span>
						</span>
						{#if entry.total !== 0}
							<Money amount={entry.total} currency={entry.currency} bold colored class="text-lg" />
						{/if}
						<ChevronDown
							class="size-4 shrink-0 text-muted-foreground transition-transform group-data-[state=open]:rotate-180"
							aria-hidden="true"
						/>
					</Collapsible.Trigger>
					<Collapsible.Content>
						<ul class="border-t bg-muted/30">
							{#each entry.groups as group (group.groupId)}
								<li
									class="flex items-center justify-between gap-3 px-4 py-2 ps-12"
									data-testid="global-balance-group"
								>
									<a
										href={tabPath(group.groupId, 'balances')}
										class="min-w-0 truncate text-sm hover:underline"
									>
										{group.name}
									</a>
									<Money amount={group.balance} currency={entry.currency} colored class="text-sm" />
								</li>
							{/each}
						</ul>
					</Collapsible.Content>
				</Collapsible.Root>
			</li>
		{/each}
	</ul>
</section>
