<script lang="ts">
	import { m } from '#lib/i18n/index.svelte.js';
	import { Ellipsis, ListFilter, Pause, Pencil, Play, Square } from '@lucide/svelte';
	import CategoryIcon from '#lib/components/app/category-icon.svelte';
	import ListRow from '#lib/components/app/list-row.svelte';
	import Money from '#lib/components/app/money.svelte';
	import StatusChip from '#lib/components/app/status-chip.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import type { Currency } from '#lib/currency.js';
	import { formatDateOnly } from '#lib/format.js';
	import { formatPrefs } from '#lib/format-prefs.svelte.js';
	import { categoryIcon } from '#lib/groups/category-icons.js';
	import {
		cadenceOf,
		cadenceText,
		isOnlineOnly,
		seriesActions,
		type RecurringRow,
		type SeriesAction
	} from '#lib/groups/recurring-list.js';
	import { cn } from '#lib/utils.js';

	let {
		row,
		currency,
		categoryKey,
		offline,
		readOnly = false,
		highlighted = false,
		onAction
	}: {
		row: RecurringRow;
		currency: Currency;
		categoryKey?: string;
		offline: boolean;
		/** The group is scheduled for deletion: only the actions that change nothing remain. */
		readOnly?: boolean;
		/** The row a link from an expense points at. */
		highlighted?: boolean;
		onAction: (action: SeriesAction, row: RecurringRow) => void;
	} = $props();

	const locale = $derived(formatPrefs.formatLocale ?? 'en');
	const date = (value: string) => formatDateOnly(value, locale, { dateStyle: 'medium' });
	const cadence = $derived(cadenceText(cadenceOf(row.series, row.lastDate), locale));
	const actions = $derived(
		seriesActions(row).filter((action) => !readOnly || !isOnlineOnly(action))
	);
	const paidFor = $derived.by(() => {
		if (!row.paidFor) return '';
		const people =
			row.paidFor.paidFor === 'everyone'
				? m('ExpenseCard.everyone')
				: row.paidFor.paidFor.join(', ');
		return row.paidFor.kind === 'paidBy'
			? m('RecurringRow.paidBy', { payer: row.paidFor.payer, paidFor: people })
			: m('RecurringRow.receivedBy', { payer: row.paidFor.payer, paidFor: people });
	});
</script>

<ListRow
	id={`series-${row.series.id}`}
	title={row.title}
	subtitle={cadence}
	class={cn(highlighted && 'bg-muted/60')}
>
	{#snippet leading()}
		<CategoryIcon icon={categoryIcon(categoryKey)} />
	{/snippet}
	{#snippet chips()}
		<span data-testid="series-status" data-status={row.series.status}>
			<StatusChip status={row.series.status} />
		</span>
	{/snippet}
	{#snippet detail()}
		<div class="mt-0.5 space-y-0.5 text-xs text-muted-foreground">
			{#if row.series.status === 'active' && row.nextDate}
				<p data-testid="series-next">
					{m('RecurringRow.next')}
					<span class="font-medium text-foreground">{date(row.nextDate)}</span>
					{#if row.overdue}({m('RecurringRow.due')}){/if}
				</p>
			{:else if row.series.status === 'ended' && row.series.ended_at}
				<p>{m('RecurringRow.endedOn')} {date(row.series.ended_at)}</p>
			{/if}
			<p>
				{#if row.lastDate}{m('RecurringRow.lastCreated')} {date(row.lastDate)} ·{/if}
				{m('RecurringRow.occurrences', { n: row.series.occurrences })}
			</p>
			{#if paidFor}<p class="truncate">{paidFor}</p>{/if}
			{#if row.createdBy}<p>{m('RecurringRow.createdBy', { name: row.createdBy })}</p>{/if}
		</div>
	{/snippet}
	{#snippet trailing()}
		<div class="flex shrink-0 items-center gap-1">
			{#if row.amount !== null}
				<Money amount={row.amount} {currency} bold class="text-sm text-foreground" />
			{/if}
			<DropdownMenu.DropdownMenu>
				<DropdownMenu.DropdownMenuTrigger>
					{#snippet child({ props })}
						<Button
							{...props}
							variant="ghost"
							size="icon"
							aria-label={m('RecurringRow.menu', { title: row.title })}
						>
							<Ellipsis />
						</Button>
					{/snippet}
				</DropdownMenu.DropdownMenuTrigger>
				<DropdownMenu.DropdownMenuContent align="end" class="w-56">
					{#each actions as action (action)}
						<DropdownMenu.DropdownMenuItem
							variant={action === 'stop' ? 'destructive' : 'default'}
							disabled={offline && isOnlineOnly(action)}
							title={offline && isOnlineOnly(action) ? m('RecurringRow.offline') : undefined}
							onSelect={() => onAction(action, row)}
						>
							{#if action === 'edit'}<Pencil />
							{:else if action === 'occurrences'}<ListFilter />
							{:else if action === 'pause'}<Pause />
							{:else if action === 'resume'}<Play />
							{:else}<Square />{/if}
							{m(`RecurringRow.actions.${action}`)}
						</DropdownMenu.DropdownMenuItem>
					{/each}
				</DropdownMenu.DropdownMenuContent>
			</DropdownMenu.DropdownMenu>
		</div>
	{/snippet}
</ListRow>
