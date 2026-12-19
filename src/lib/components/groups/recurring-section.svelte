<script lang="ts">
	import { m } from '#lib/i18n/index.svelte.js';
	import { ArrowDownUp, Repeat } from '@lucide/svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { toast } from 'svelte-sonner';
	import { pauseSeries, resumeSeries, stopSeries } from '#lib/api/series.js';
	import ChoiceChips from '#lib/components/app/choice-chips.svelte';
	import ConfirmDialog from '#lib/components/app/confirm-dialog.svelte';
	import EmptyState from '#lib/components/app/empty-state.svelte';
	import Money from '#lib/components/app/money.svelte';
	import SectionCard from '#lib/components/app/section-card.svelte';
	import Shimmer from '#lib/components/app/shimmer.svelte';
	import RecurringRow from '#lib/components/groups/recurring-row.svelte';
	import ResumeSeriesDialog from '#lib/components/groups/resume-series-dialog.svelte';
	import * as Select from '#lib/components/ui/select/index.js';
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
	import { expenseEditPath, occurrencesPath } from '#lib/groups/shell.js';
	import { repo } from '#lib/repo/index.js';

	/** The group's recurring expenses with their actions, a section of the Information tab. */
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
			unknownTitle: m('RecurringPage.unknownTitle')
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
	// The list sits below the group information, so a deep link has to bring its row into view.
	$effect(() => {
		if (!highlightedId || !store.ready) return;
		document
			.getElementById(`series-${highlightedId}`)
			?.scrollIntoView({ block: 'center', behavior: 'smooth' });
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
				if (row.template) goto(expenseEditPath(groupId, row.template.id));
				break;
			case 'occurrences':
				goto(occurrencesPath(groupId, row.series.id));
				break;
			case 'pause':
				run(
					() => pauseSeries(groupId, row.series.id),
					m('RecurringPage.pause.done', { name: row.title }),
					m('RecurringPage.pause.failed')
				);
				break;
			case 'resume':
				if (hasMissedPeriods(row, today)) {
					resuming = row;
					resumeOpen = true;
				} else {
					run(
						() => resumeSeries(groupId, row.series.id, true),
						m('RecurringPage.resume.done', { name: row.title }),
						m('RecurringPage.resume.failed')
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
			throw new Error(seriesErrorMessage(err, m('RecurringPage.stop.failed')));
		}
		toast.success(m('RecurringPage.stop.done', { name: row.title }));
		await store.refresh();
	}

	async function confirmResume(skipMissed: boolean) {
		if (!resuming) return;
		const row = resuming;
		try {
			await resumeSeries(store.groupId, row.series.id, skipMissed);
		} catch (err) {
			throw new Error(seriesErrorMessage(err, m('RecurringPage.resume.failed')));
		}
		toast.success(m('RecurringPage.resume.done', { name: row.title }));
		await store.refresh();
	}
</script>

{#if currency}
	{#snippet offlineNote()}
		<span data-testid="recurring-offline">{m('RecurringPage.offline')}</span>
	{/snippet}
	<SectionCard
		title={m('RecurringPage.heading')}
		description={offline ? offlineNote : undefined}
		flush
		data-testid="recurring"
	>
		{#if summary.count > 0}
			<section
				class="border-b px-4 py-3"
				aria-label={m('RecurringPage.summary.label')}
				data-testid="recurring-summary"
			>
				<p class="text-sm text-muted-foreground">{m('RecurringPage.summary.label')}</p>
				<p class="text-2xl font-bold">
					<Money amount={summary.monthly} {currency} />
					<span class="text-base font-normal text-muted-foreground">
						{m('RecurringPage.summary.month')}
					</span>
				</p>
				<p class="text-sm text-muted-foreground">
					<Money amount={summary.yearly} {currency} />
					{m('RecurringPage.summary.year')} · {m('RecurringPage.summary.series', {
						n: summary.count
					})}
				</p>
			</section>
		{/if}

		<div class="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
			<ChoiceChips
				label={m('RecurringPage.filterLabel')}
				choices={SERIES_FILTERS.map((option) => ({
					value: option,
					label: m(`RecurringPage.filters.${option}`),
					count: counts[option],
					testid: `filter-${option}`
				}))}
				value={filter}
				onchange={(option) => (filter = option)}
			/>
			<Select.Root type="single" bind:value={sort}>
				<Select.Trigger
					size="sm"
					aria-label={m('RecurringPage.sortLabel')}
					data-testid="series-sort"
				>
					<ArrowDownUp class="size-4 text-muted-foreground" aria-hidden="true" />
					{m(`RecurringPage.sorts.${sort}`)}
				</Select.Trigger>
				<Select.Content>
					{#each SERIES_SORTS as option (option)}
						<Select.Item
							value={option}
							label={m(`RecurringPage.sorts.${option}`)}
							data-testid={`series-sort-${option}`}
						/>
					{/each}
				</Select.Content>
			</Select.Root>
		</div>

		{#if !store.ready}
			<div class="p-4"><Shimmer rows={2} /></div>
		{:else if visible.length === 0}
			<EmptyState
				title={m(`RecurringPage.empty.${filter}.title`)}
				description={m(`RecurringPage.empty.${filter}.hint`)}
				icon={Repeat}
			/>
		{:else}
			<ul class="divide-y" data-testid="series-list">
				{#each visible as row (row.series.id)}
					<RecurringRow
						{row}
						{currency}
						categoryKey={categoryKeys.get(row.categoryId)}
						{offline}
						readOnly={context.readOnly}
						highlighted={row.series.id === highlightedId}
						onAction={handle}
					/>
				{/each}
			</ul>
		{/if}
	</SectionCard>

	<ConfirmDialog
		bind:open={stopOpen}
		title={m('RecurringPage.stop.title', { name: stopping?.title ?? '' })}
		description={m('RecurringPage.stop.description')}
		confirmLabel={m('RecurringPage.stop.confirm')}
		onConfirm={confirmStop}
	/>
	<ResumeSeriesDialog
		bind:open={resumeOpen}
		title={resuming?.title ?? ''}
		onConfirm={confirmResume}
	/>
{/if}
