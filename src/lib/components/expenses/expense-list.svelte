<script lang="ts">
	import dayjs from 'dayjs';
	import { Plus, SearchX } from '@lucide/svelte';
	import EmptyState from '#lib/components/app/empty-state.svelte';
	import Shimmer from '#lib/components/app/shimmer.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import type { Currency } from '#lib/currency.js';
	import type { CategoryRow, ExpenseRow } from '#lib/db/types.js';
	import type { PendingMark } from '#lib/outbox/optimistic.js';
	import { EXPENSE_GROUPS, getGroupedExpensesByDate, getWeekStartsOn } from '#lib/date-groups.js';
	import { formatPrefs } from '#lib/format-prefs.svelte.js';
	import { countDocuments, PAGE_SIZE, searchExpenses } from '#lib/groups/expense-list.js';
	import ExpenseCard from './expense-card.svelte';
	import ExpenseSearch from './expense-search.svelte';

	let {
		groupId,
		expenses,
		participants,
		documents,
		categories,
		currency,
		activeParticipantId,
		marks,
		ready
	}: {
		groupId: string;
		expenses: readonly ExpenseRow[];
		participants: readonly { id: string; name: string }[];
		documents: readonly { expense: string }[];
		categories: readonly CategoryRow[];
		currency: Currency;
		activeParticipantId?: string;
		/** Waiting changes by expense id. */
		marks?: ReadonlyMap<string, PendingMark>;
		/** The mirror has been read; before that the list shows placeholders, not "no expenses". */
		ready: boolean;
	} = $props();

	const t = {
		headings: {
			upcoming: 'Upcoming',
			thisWeek: 'This week',
			earlierThisMonth: 'Earlier this month',
			lastMonth: 'Last month',
			earlierThisYear: 'Earlier this year',
			lastYear: 'Last year',
			older: 'Older'
		},
		noExpenses: 'No expenses yet',
		noExpensesHint: 'Add the first one and see who owes whom.',
		create: 'Add expense',
		noMatches: (query: string) => `No expenses match “${query}”`,
		noMatchesHint: 'Check the spelling or try a shorter search.'
	};

	const SEARCH_DELAY_MS = 300;

	let query = $state('');
	let debounced = $state('');
	let limit = $state(PAGE_SIZE);
	let sentinel = $state<HTMLElement>();

	$effect(() => {
		const next = query;
		if (next === '') {
			debounced = '';
			return;
		}
		const timer = setTimeout(() => (debounced = next), SEARCH_DELAY_MS);
		return () => clearTimeout(timer);
	});

	// A new search starts again from the top
	$effect(() => {
		debounced;
		limit = PAGE_SIZE;
	});

	const categoryKeys = $derived(new Map(categories.map((c) => [c.id, c.key])));
	const documentCounts = $derived(countDocuments(documents));
	const matches = $derived(searchExpenses(expenses, debounced));
	const visible = $derived(matches.slice(0, limit));
	const hasMore = $derived(matches.length > limit);

	const weekStartsOn = $derived(getWeekStartsOn(formatPrefs.formatLocale));
	const today = dayjs();
	// The list is sorted newest first, so every group is a run of the visible prefix
	const sections = $derived.by(() => {
		const grouped = getGroupedExpensesByDate(
			visible.map((row) => ({ expenseDate: row.expense_date, row })),
			today,
			weekStartsOn
		);
		return Object.values(EXPENSE_GROUPS).flatMap((group) => {
			const items = grouped[group];
			return items ? [{ group, rows: items.map((item) => item.row) }] : [];
		});
	});

	// Revealing more rows moves the sentinel down; observing again also covers a tall screen that
	// still shows it after a page was added
	$effect(() => {
		limit;
		if (!sentinel || !hasMore) return;
		const observer = new IntersectionObserver(
			(entries) => {
				if (entries.some((entry) => entry.isIntersecting)) limit += PAGE_SIZE;
			},
			{ rootMargin: '600px' }
		);
		observer.observe(sentinel);
		return () => observer.disconnect();
	});

	const createHref = $derived(`/groups/${groupId}/expenses/create`);
</script>

{#if !ready}
	<Shimmer rows={6} class="h-16" />
{:else if expenses.length === 0}
	<EmptyState title={t.noExpenses} description={t.noExpensesHint}>
		<Button href={createHref}><Plus /> {t.create}</Button>
	</EmptyState>
{:else}
	<div class="flex flex-col gap-4">
		<div class="flex items-center gap-2">
			<ExpenseSearch bind:value={query} />
			<Button href={createHref}><Plus /> {t.create}</Button>
		</div>

		{#if matches.length === 0}
			<EmptyState title={t.noMatches(debounced)} description={t.noMatchesHint} icon={SearchX} />
		{:else}
			<div class="flex flex-col gap-5">
				{#each sections as { group, rows } (group)}
					<section aria-labelledby={`expenses-${group}`}>
						<h2
							id={`expenses-${group}`}
							class="mb-1.5 px-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase"
						>
							{t.headings[group]}
						</h2>
						<ul class="divide-y rounded-xl border bg-card">
							{#each rows as expense (expense.id)}
								<ExpenseCard
									{expense}
									{currency}
									{groupId}
									{participants}
									categoryKey={categoryKeys.get(expense.category)}
									documentCount={documentCounts.get(expense.id)}
									{activeParticipantId}
									mark={marks?.get(expense.id)}
								/>
							{/each}
						</ul>
					</section>
				{/each}
			</div>
			{#if hasMore}
				<div bind:this={sentinel}>
					<Shimmer rows={2} class="h-16" />
				</div>
			{/if}
		{/if}
	</div>
{/if}
