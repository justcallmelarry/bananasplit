<script lang="ts">
	import type { Component } from 'svelte';
	import {
		Activity,
		Crown,
		Hourglass,
		Link,
		LogOut,
		Pause,
		Pencil,
		Play,
		Plus,
		RefreshCw,
		Archive,
		ArchiveRestore,
		ChevronDown,
		Repeat,
		Settings,
		Square,
		Timer,
		Trash,
		Undo2,
		Unlink,
		UserMinus,
		UserPlus
	} from '@lucide/svelte';
	import { m } from '#lib/i18n/index.svelte.js';
	import CategoryIcon from '#lib/components/app/category-icon.svelte';
	import StatusChip from '#lib/components/app/status-chip.svelte';
	import * as Collapsible from '#lib/components/ui/collapsible/index.js';
	import { formatLongDateTime } from '#lib/format.js';
	import type { Currency } from '#lib/currency.js';
	import { formatPrefs } from '#lib/format-prefs.svelte.js';
	import { activitySentence, type ActivityEntry } from '#lib/groups/activity-view.js';
	import { changeLines } from '#lib/groups/expense-changes.js';
	import { expenseNumberLabel } from '#lib/groups/expense-list.js';
	import { expensePath, seriesPath } from '#lib/groups/shell.js';
	import type { ActivityType } from '#lib/types.js';

	let {
		entry,
		groupId,
		currency,
		linkExpense = true
	}: {
		entry: ActivityEntry;
		groupId: string;
		/** The group's, for the amounts in an edit's changes. */
		currency?: Currency;
		/** Off on the expense's own page, where the title would link to itself. */
		linkExpense?: boolean;
	} = $props();

	const ICONS: Record<ActivityType, Component> = {
		UPDATE_GROUP: Settings,
		CREATE_EXPENSE: Plus,
		UPDATE_EXPENSE: Pencil,
		DELETE_EXPENSE: Trash,
		SCHEDULE_GROUP_DELETION: Hourglass,
		RESTORE_GROUP: Undo2,
		RECURRING_CREATED: Repeat,
		RECURRING_OCCURRENCE: Timer,
		RECURRING_UPDATED: Repeat,
		RECURRING_PAUSED: Pause,
		RECURRING_RESUMED: Play,
		RECURRING_ENDED: Square,
		EXPENSES_BATCH_CREATED: Activity,
		MEMBER_JOINED: UserPlus,
		MEMBER_LEFT: LogOut,
		MEMBER_REMOVED: UserMinus,
		OWNERSHIP_TRANSFERRED: Crown,
		PARTICIPANT_LINKED: Link,
		PARTICIPANT_UNLINKED: Unlink,
		INVITE_REGENERATED: RefreshCw,
		ARCHIVE_GROUP: Archive,
		UNARCHIVE_GROUP: ArchiveRestore,
		RESTORE_EXPENSE: Undo2
	};

	const parts = $derived(activitySentence(entry, formatPrefs.dateFormat));
	const when = $derived(formatLongDateTime(entry.time, formatPrefs.dateFormat));
	const expenseHref = $derived(
		linkExpense && entry.expenseId ? expensePath(groupId, entry.expenseId) : null
	);
	const changes = $derived(
		currency
			? changeLines(entry.changes, {
					currency,
					dateFormat: formatPrefs.dateFormat,
					money: formatPrefs.moneyOptions
				})
			: []
	);
	const number = $derived(expenseNumberLabel(entry.expenseNumber ?? undefined));
	const seriesHref = $derived(entry.seriesId ? seriesPath(groupId, entry.seriesId) : null);
</script>

<li class="flex gap-3 px-4 py-3" data-type={entry.type}>
	<CategoryIcon icon={ICONS[entry.type]} />
	<div class="min-w-0 flex-1">
		<p class="text-sm break-words">
			{#each parts as part, index (index)}
				{#if part.kind === 'text'}
					{part.text}
				{:else if part.kind === 'title' && expenseHref}
					<a class="font-medium underline-offset-4 hover:underline" href={expenseHref}>
						{#if number}{@render numberTag()}{/if}{part.text}
					</a>
				{:else if part.kind === 'title' && number}
					<span class="font-medium">{@render numberTag()}{part.text}</span>
				{:else}
					<span class="font-medium">{part.text}</span>
				{/if}
			{/each}
		</p>
		{#if entry.cadence}
			<p class="text-sm text-muted-foreground">{entry.cadence}</p>
		{/if}
		<p class="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
			<time datetime={entry.time.toISOString()}>{when}</time>
			{#if entry.automatic}
				<StatusChip status="automatic" label={m('ActivityPage.automatic')} />
			{/if}
			{#if seriesHref}
				<a class="underline-offset-4 hover:underline" href={seriesHref}>
					{m('ActivityPage.series')}
				</a>
			{/if}
		</p>
		{#if changes.length === 1}
			{@render changeList()}
		{:else if changes.length > 1}
			<Collapsible.Root>
				<Collapsible.Trigger
					class="group mt-1 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
					data-testid="activity-changes-toggle"
				>
					{m('ActivityPage.changes', { count: changes.length })}
					<ChevronDown
						class="size-4 transition-transform group-data-[state=open]:rotate-180"
						aria-hidden="true"
					/>
				</Collapsible.Trigger>
				<Collapsible.Content>
					{@render changeList()}
				</Collapsible.Content>
			</Collapsible.Root>
		{/if}
	</div>
</li>

{#snippet numberTag()}
	<span
		class="font-normal text-muted-foreground tabular-nums"
		data-testid="activity-expense-number"
	>
		{number}
	</span>{' '}
{/snippet}

{#snippet changeList()}
	<ul class="mt-1 space-y-0.5 text-sm text-muted-foreground" data-testid="activity-changes">
		{#each changes as line, index (index)}
			<li class="break-words">{line}</li>
		{/each}
	</ul>
{/snippet}
