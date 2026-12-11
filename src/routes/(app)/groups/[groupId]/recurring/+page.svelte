<script lang="ts">
	import { Repeat } from '@lucide/svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { toast } from 'svelte-sonner';
	import { pauseSeries, resumeSeries, stopSeries } from '#lib/api/series.js';
	import ConfirmDialog from '#lib/components/app/confirm-dialog.svelte';
	import EmptyState from '#lib/components/app/empty-state.svelte';
	import Money from '#lib/components/app/money.svelte';
	import Shimmer from '#lib/components/app/shimmer.svelte';
	import ExpensesSwitch from '#lib/components/groups/expenses-switch.svelte';
	import RecurringRow from '#lib/components/groups/recurring-row.svelte';
	import ResumeSeriesDialog from '#lib/components/groups/resume-series-dialog.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { connectivity } from '#lib/connectivity/connectivity.svelte.js';
	import { getCurrencyFromGroup } from '#lib/currency.js';
	import { todayDateOnly } from '#lib/format.js';
	import { getGroupContext } from '#lib/groups/group-context.svelte.js';
	import {
		buildRecurringRows,
		filterSeries,
		hasMissedPeriods,
		recurringCostSummary,
		SERIES_FILTERS,
		SERIES_SORTS,
		seriesCounts,
		seriesErrorMessage,
		sortSeries,
		type RecurringRow as Row,
		type SeriesAction,
		type SeriesFilter,
		type SeriesSort
	} from '#lib/groups/recurring-list.js';
	import { occurrencesPath } from '#lib/groups/shell.js';
	import { repo } from '#lib/repo/index.js';
	import { cn } from '#lib/utils.js';

	const t = {
		title: 'Recurring · bananasplit',
		unknownTitle: 'Deleted expense',
		summary: {
			label: 'Active recurring cost',
			month: 'per month',
			year: 'per year',
			series: (n: number) => `${n} active ${n === 1 ? 'series' : 'series'}`
		},
		filterLabel: 'Show',
		filters: { active: 'Active', paused: 'Paused', ended: 'Ended', all: 'All' } satisfies Record<
			SeriesFilter,
			string
		>,
		sortLabel: 'Sort by',
		sorts: {
			next: 'Next occurrence',
			name: 'Name',
			amount: 'Amount'
		} satisfies Record<SeriesSort, string>,
		offline:
			"You're offline. You can read this list, but pausing, resuming and stopping need a connection.",
		empty: {
			active: {
				title: 'No active recurring expenses',
				hint: 'Open the Advanced section of an expense and choose how often it repeats.'
			},
			paused: { title: 'Nothing is paused', hint: 'Paused recurring expenses show up here.' },
			ended: { title: 'Nothing has ended', hint: 'Recurring expenses you stop show up here.' },
			all: {
				title: 'No recurring expenses yet',
				hint: 'Open the Advanced section of an expense and choose how often it repeats.'
			}
		} satisfies Record<SeriesFilter, { title: string; hint: string }>,
		pause: {
			done: (name: string) => `${name} is paused`,
			failed: "Couldn't pause it. Try again."
		},
		resume: {
			done: (name: string) => `${name} is active again`,
			failed: "Couldn't resume it. Try again."
		},
		stop: {
			title: (name: string) => `Stop ${name} for good?`,
			description:
				'No more expenses will be made and it cannot be resumed. The expenses already made stay in the group.',
			confirm: 'Stop for good',
			done: (name: string) => `${name} was stopped`,
			failed: "Couldn't stop it. Try again."
		}
	};

	const context = getGroupContext();
	const store = $derived(context.store);
	const group = $derived(context.group);
	const currency = $derived(group ? getCurrencyFromGroup(group) : null);
	const categoryKeys = $derived(new Map(repo.groups.categories.map((c) => [c.id, c.key])));
	const offline = $derived(!connectivity.online);

	const today = $derived(todayDateOnly());
	const rows = $derived(
		buildRecurringRows({
			series: store.series,
			expenses: store.expenses,
			participants: store.participants,
			today,
			unknownTitle: t.unknownTitle
		})
	);
	const counts = $derived(seriesCounts(rows));
	const summary = $derived(recurringCostSummary(rows));

	let filter = $state<SeriesFilter>('active');
	let sort = $state<SeriesSort>('next');
	const visible = $derived(sortSeries(filterSeries(rows, filter), sort));

	const highlightedId = $derived(page.url.searchParams.get('series'));
	$effect(() => {
		if (highlightedId) filter = 'all';
	});

	let stopping = $state<Row | null>(null);
	let resuming = $state<Row | null>(null);
	let stopOpen = $state(false);
	let resumeOpen = $state(false);

	async function run(action: () => Promise<unknown>, done: string, failed: string) {
		try {
			await action();
		} catch (err) {
			toast.error(seriesErrorMessage(err, failed));
			return;
		}
		toast.success(done);
		await store.refresh();
	}

	function handle(action: SeriesAction, row: Row) {
		const groupId = store.groupId;
		switch (action) {
			case 'edit':
				if (row.template) goto(`/groups/${groupId}/expenses/${row.template.id}/edit`);
				break;
			case 'occurrences':
				goto(occurrencesPath(groupId, row.series.id));
				break;
			case 'pause':
				run(() => pauseSeries(groupId, row.series.id), t.pause.done(row.title), t.pause.failed);
				break;
			case 'resume':
				if (hasMissedPeriods(row, today)) {
					resuming = row;
					resumeOpen = true;
				} else {
					run(
						() => resumeSeries(groupId, row.series.id, true),
						t.resume.done(row.title),
						t.resume.failed
					);
				}
				break;
			case 'stop':
				stopping = row;
				stopOpen = true;
				break;
		}
	}

	async function confirmStop() {
		if (!stopping) return;
		const row = stopping;
		try {
			await stopSeries(store.groupId, row.series.id);
		} catch (err) {
			throw new Error(seriesErrorMessage(err, t.stop.failed));
		}
		toast.success(t.stop.done(row.title));
		await store.refresh();
	}

	async function confirmResume(skipMissed: boolean) {
		if (!resuming) return;
		const row = resuming;
		try {
			await resumeSeries(store.groupId, row.series.id, skipMissed);
		} catch (err) {
			throw new Error(seriesErrorMessage(err, t.resume.failed));
		}
		toast.success(t.resume.done(row.title));
		await store.refresh();
	}
</script>

<svelte:head><title>{t.title}</title></svelte:head>

{#if group && currency}
	<div class="flex flex-col gap-4">
		<ExpensesSwitch groupId={store.groupId} active="recurring" activeSeries={counts.active} />

		{#if offline}
			<p class="text-sm text-muted-foreground" data-testid="recurring-offline">{t.offline}</p>
		{/if}

		{#if summary.count > 0}
			<section
				class="rounded-xl border bg-card px-4 py-3"
				aria-label={t.summary.label}
				data-testid="recurring-summary"
			>
				<p class="text-sm text-muted-foreground">{t.summary.label}</p>
				<p class="text-2xl font-bold">
					<Money amount={summary.monthly} {currency} />
					<span class="text-base font-normal text-muted-foreground">{t.summary.month}</span>
				</p>
				<p class="text-sm text-muted-foreground">
					<Money amount={summary.yearly} {currency} />
					{t.summary.year} · {t.summary.series(summary.count)}
				</p>
			</section>
		{/if}

		<div class="flex flex-wrap items-center justify-between gap-2">
			<div class="flex flex-wrap gap-1" role="group" aria-label={t.filterLabel}>
				{#each SERIES_FILTERS as option (option)}
					<Button
						variant={filter === option ? 'default' : 'outline'}
						size="sm"
						aria-pressed={filter === option}
						data-testid={`filter-${option}`}
						onclick={() => (filter = option)}
					>
						{t.filters[option]}
						<span class={cn('tabular-nums', filter !== option && 'text-muted-foreground')}>
							{counts[option]}
						</span>
					</Button>
				{/each}
			</div>
			<label class="flex items-center gap-2 text-sm text-muted-foreground">
				{t.sortLabel}
				<select
					class="h-8 rounded-md border bg-background px-2 text-sm text-foreground"
					bind:value={sort}
					data-testid="series-sort"
				>
					{#each SERIES_SORTS as option (option)}
						<option value={option}>{t.sorts[option]}</option>
					{/each}
				</select>
			</label>
		</div>

		{#if !store.ready}
			<Shimmer rows={2} />
		{:else if visible.length === 0}
			<EmptyState title={t.empty[filter].title} description={t.empty[filter].hint} icon={Repeat} />
		{:else}
			<ul class="divide-y overflow-hidden rounded-xl border bg-card" data-testid="series-list">
				{#each visible as row (row.series.id)}
					<RecurringRow
						{row}
						{currency}
						categoryKey={categoryKeys.get(row.categoryId)}
						{offline}
						highlighted={row.series.id === highlightedId}
						onAction={handle}
					/>
				{/each}
			</ul>
		{/if}
	</div>

	<ConfirmDialog
		bind:open={stopOpen}
		title={t.stop.title(stopping?.title ?? '')}
		description={t.stop.description}
		confirmLabel={t.stop.confirm}
		onConfirm={confirmStop}
	/>
	<ResumeSeriesDialog
		bind:open={resumeOpen}
		title={resuming?.title ?? ''}
		onConfirm={confirmResume}
	/>
{/if}
