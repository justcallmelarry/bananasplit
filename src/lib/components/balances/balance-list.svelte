<script lang="ts">
	import { m } from '#lib/i18n/index.svelte.js';
	import Money from '#lib/components/app/money.svelte';
	import type { Currency } from '#lib/currency.js';
	import type { BalanceRow } from '#lib/groups/balances-view.js';
	import { cn } from '#lib/utils.js';

	/**
	 * Every participant's balance with a bar from the centre: left when they owe, right when they
	 * are owed. The sign and the words carry the meaning; the colour only backs them up.
	 */
	let {
		rows,
		currency,
		activeParticipantId
	}: { rows: BalanceRow[]; currency: Currency; activeParticipantId?: string } = $props();
</script>

<ul class="divide-y rounded-xl border bg-card">
	{#each rows as row (row.participantId)}
		<li
			class={cn(
				'flex flex-col gap-2 px-4 py-3 first:rounded-t-xl last:rounded-b-xl',
				row.participantId === activeParticipantId && 'bg-accent/50'
			)}
			aria-current={row.participantId === activeParticipantId ? 'true' : undefined}
		>
			<div class="flex items-baseline justify-between gap-3">
				<p class="min-w-0 truncate">
					<span class="font-medium">{row.name}</span>
					{#if row.participantId === activeParticipantId}
						<span class="text-xs text-muted-foreground">({m('BalanceList.you')})</span>
					{/if}
					<span class="ms-1 text-sm text-muted-foreground">
						{row.total > 0
							? m('BalanceList.owed')
							: row.total < 0
								? m('BalanceList.owes')
								: m('BalanceList.settled')}
					</span>
				</p>
				<Money amount={row.total} {currency} bold colored />
			</div>
			<div class="relative h-2 rounded-full bg-muted" aria-hidden="true">
				<span class="absolute inset-y-0 start-1/2 w-px bg-border"></span>
				{#if row.total < 0}
					<span
						class="absolute inset-y-0 end-1/2 rounded-s-full bg-negative"
						style:width="{row.barPercent / 2}%"
					></span>
				{:else if row.total > 0}
					<span
						class="absolute inset-y-0 start-1/2 rounded-e-full bg-positive"
						style:width="{row.barPercent / 2}%"
					></span>
				{/if}
			</div>
		</li>
	{/each}
</ul>
