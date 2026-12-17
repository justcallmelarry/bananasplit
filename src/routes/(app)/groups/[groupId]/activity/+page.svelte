<script lang="ts">
	import dayjs from 'dayjs';
	import { Activity } from '@lucide/svelte';
	import { m } from '#lib/i18n/index.svelte.js';
	import ActivityItem from '#lib/components/activity/activity-item.svelte';
	import EmptyState from '#lib/components/app/empty-state.svelte';
	import Shimmer from '#lib/components/app/shimmer.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { connectivity } from '#lib/connectivity/connectivity.svelte.js';
	import { getCurrencyFromGroup } from '#lib/currency.js';
	import { EXPENSE_GROUPS, getGroupedExpensesByDate, getWeekStartsOn } from '#lib/date-groups.js';
	import { todayDateOnly as localDay } from '#lib/format.js';
	import { formatPrefs } from '#lib/format-prefs.svelte.js';
	import { buildActivityEntries } from '#lib/groups/activity-view.js';
	import { getGroupContext } from '#lib/groups/group-context.svelte.js';

	const PAGE_SIZE = 25;

	const context = getGroupContext();
	const store = $derived(context.store);
	const currency = $derived(context.group ? getCurrencyFromGroup(context.group) : undefined);

	const entries = $derived(
		buildActivityEntries({
			activities: store.activities,
			participants: store.participants,
			expenses: store.allExpenses,
			series: store.series
		})
	);

	let limit = $state(PAGE_SIZE);
	let sentinel = $state<HTMLElement>();
	const visible = $derived(entries.slice(0, limit));
	const status = $derived(store.olderStatus);
	const hasMore = $derived(entries.length > limit || store.hasOlderActivities);

	// At the end of what is on the device, the next page comes from the server.
	async function fetchOlder() {
		await store.loadOlderActivities();
		if (store.olderStatus === 'idle') limit += PAGE_SIZE;
	}

	// A page that waited for a connection is fetched as soon as there is one.
	$effect(() => {
		if (status === 'offline' && connectivity.online) void fetchOlder();
	});

	const weekStartsOn = $derived(getWeekStartsOn(formatPrefs.formatLocale));
	const sections = $derived.by(() => {
		const grouped = getGroupedExpensesByDate(
			visible.map((entry) => ({ expenseDate: localDay(entry.time), entry })),
			dayjs(),
			weekStartsOn
		);
		return Object.values(EXPENSE_GROUPS).flatMap((group) => {
			const items = grouped[group];
			return items ? [{ group, entries: items.map((item) => item.entry) }] : [];
		});
	});

	$effect(() => {
		limit;
		if (!sentinel || !hasMore) return;
		const atEnd = () => entries.length <= limit;
		const observer = new IntersectionObserver(
			(observed) => {
				if (!observed.some((entry) => entry.isIntersecting)) return;
				if (atEnd()) void fetchOlder();
				else limit += PAGE_SIZE;
			},
			{ rootMargin: '600px' }
		);
		observer.observe(sentinel);
		return () => observer.disconnect();
	});
</script>

<svelte:head><title>{m('PageTitle.activity')}</title></svelte:head>

{#if !store.ready}
	<Shimmer rows={6} class="h-16" />
{:else if entries.length === 0}
	<EmptyState
		title={m('ActivityPage.empty.title')}
		description={m('ActivityPage.empty.hint')}
		icon={Activity}
	/>
{:else}
	<div class="flex flex-col gap-5" data-testid="activity-list">
		{#each sections as { group, entries: rows } (group)}
			<section aria-labelledby={`activity-${group}`}>
				<h2
					id={`activity-${group}`}
					class="mb-1.5 px-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase"
				>
					{m(`ExpenseList.headings.${group}`)}
				</h2>
				<ul class="divide-y rounded-xl border bg-card">
					{#each rows as entry (entry.id)}
						<ActivityItem {entry} groupId={store.groupId} {currency} />
					{/each}
				</ul>
			</section>
		{/each}
		{#if hasMore}
			{#if status === 'offline' || status === 'error'}
				<div
					class="flex flex-col items-center gap-2 px-1 text-center text-xs text-muted-foreground"
					data-testid="activity-older-unavailable"
					data-status={status}
				>
					<p>
						{status === 'offline' ? m('ActivityPage.olderOffline') : m('ActivityPage.olderFailed')}
					</p>
					<Button size="sm" variant="outline" onclick={() => void fetchOlder()}>
						{m('Errors.retry')}
					</Button>
				</div>
			{:else}
				<div bind:this={sentinel} data-testid="activity-more">
					<Shimmer rows={2} class="h-16" />
				</div>
			{/if}
		{/if}
	</div>
{/if}
