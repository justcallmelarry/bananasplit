<script lang="ts">
	import { m } from '#lib/i18n/index.svelte.js';
	import { Copy, EllipsisVertical, Pencil, Repeat, RotateCcw, Trash2 } from '@lucide/svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { untrack } from 'svelte';
	import { toast } from 'svelte-sonner';
	import ActivityItem from '#lib/components/activity/activity-item.svelte';
	import CategoryIcon from '#lib/components/app/category-icon.svelte';
	import ConfirmDialog from '#lib/components/app/confirm-dialog.svelte';
	import LinkedText from '#lib/components/app/linked-text.svelte';
	import Money from '#lib/components/app/money.svelte';
	import NotFound from '#lib/components/app/not-found.svelte';
	import PageHeader from '#lib/components/app/page-header.svelte';
	import SectionCard from '#lib/components/app/section-card.svelte';
	import Shimmer from '#lib/components/app/shimmer.svelte';
	import StatusChip from '#lib/components/app/status-chip.svelte';
	import DocumentThumbnail from '#lib/components/documents/document-thumbnail.svelte';
	import DocumentViewer from '#lib/components/documents/document-viewer.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import { config } from '#lib/config.svelte.js';
	import { connectivity } from '#lib/connectivity/connectivity.svelte.js';
	import { getCurrency, getCurrencyFromGroup } from '#lib/currency.js';
	import { formatDecimalInput, formatMoney } from '#lib/money.js';
	import { formatPrefs } from '#lib/format-prefs.svelte.js';
	import { buildActivityEntries } from '#lib/groups/activity-view.js';
	import { categoryIcon } from '#lib/groups/category-icons.js';
	import { categoryLabel } from '#lib/groups/category-names.js';
	import {
		canRestoreExpense,
		isDeletedExpense,
		plannedPurgeDay,
		purgeDay
	} from '#lib/groups/deleted-expenses.js';
	import { expenseBalanceFor, expenseNumberLabel } from '#lib/groups/expense-list.js';
	import { shareLines } from '#lib/groups/expense-view.js';
	import { getGroupContext } from '#lib/groups/group-context.svelte.js';
	import { cadenceOf, cadenceText } from '#lib/groups/recurring-list.js';
	import {
		deletedExpensesPath,
		expenseEditPath,
		occurrencesPath,
		seriesPath,
		tabPath
	} from '#lib/groups/shell.js';
	import { repo } from '#lib/repo/index.js';
	import { cn } from '#lib/utils.js';

	const context = getGroupContext();
	const store = $derived(context.store);
	const group = $derived(context.group);
	const currency = $derived(group ? getCurrencyFromGroup(group) : null);
	const listHref = $derived(tabPath(store.groupId, 'expenses'));
	const expense = $derived(store.expense(page.params.expenseId));
	const graceDays = $derived(config.current.expenseDeletionGraceDays);
	const deleted = $derived(expense ? isDeletedExpense(expense) : false);
	const restorable = $derived(expense ? canRestoreExpense(expense, graceDays) : false);
	const purgeOn = $derived(expense ? purgeDay(expense, graceDays) : '');
	const active = $derived(context.activeParticipant);
	const mark = $derived(expense ? store.pendingMark(expense.id) : undefined);

	const category = $derived(
		expense ? repo.groups.categories.find((c) => c.id === expense.category) : undefined
	);
	const nameOf = (id: string) =>
		store.participants.find((p) => p.id === id)?.name ?? m('Errors.someone');
	const originalCurrency = $derived(
		expense?.original_currency && currency && expense.original_currency !== currency.code
			? getCurrency(expense.original_currency)
			: null
	);
	const number = $derived(expenseNumberLabel(expense?.number));
	const lines = $derived(expense ? shareLines(expense, store.participants) : []);
	const balance = $derived(expense && active ? expenseBalanceFor(expense, active.id) : null);
	const documents = $derived(
		expense ? store.documents.filter((d) => d.expense === expense.id) : []
	);

	const series = $derived(
		expense?.series ? store.series.find((s) => s.id === expense.series) : undefined
	);
	const cadence = $derived.by(() => {
		if (!series) return null;
		const last = store.expenses.find((e) => e.id === series.last_expense);
		return cadenceText(cadenceOf(series, last?.expense_date ?? expense?.expense_date ?? ''));
	});

	const history = $derived(
		expense
			? buildActivityEntries({
					activities: store.expenseActivities(expense.id),
					participants: store.participants,
					expenses: store.allExpenses,
					series: store.series
				})
			: []
	);

	// The device holds the group's newest entries; the server has the rest of this expense's.
	$effect(() => {
		const id = page.params.expenseId;
		const online = connectivity.online;
		if (id && online) void untrack(() => store.loadExpenseHistory(id));
	});

	const weightText = (weight: number) => {
		const text = formatDecimalInput(weight, 2, {
			formatLocale: formatPrefs.formatLocale,
			trim: true
		});
		return expense?.split_mode === 'BY_PERCENTAGE'
			? m('ExpenseView.percent', { percent: text })
			: m('ExpenseView.shares', { count: weight / 100, shares: text });
	};

	const duplicateHref = $derived(
		`${listHref}/create?duplicate=${encodeURIComponent(page.params.expenseId ?? '')}`
	);

	let viewing = $state(false);
	let viewIndex = $state(0);
	let confirmDelete = $state(false);

	function view(index: number) {
		viewIndex = index;
		viewing = true;
	}

	async function remove() {
		if (!expense) return;
		const id = expense.id;
		await store.deleteExpense(id);
		toast.success(m('EditPage.deleted'), {
			action: { label: m('ExpenseView.undo'), onClick: () => void store.restoreExpense(id) }
		});
		await goto(listHref);
	}

	async function restore() {
		if (!expense) return;
		await store.restoreExpense(expense.id);
		toast.success(m('ExpenseView.restored'));
	}
</script>

<svelte:head><title>{expense?.title ?? m('ExpenseView.title')} · bananasplit</title></svelte:head>

{#if currency && expense}
	<PageHeader title={expense.title} back={deleted ? deletedExpensesPath(store.groupId) : listHref}>
		{#snippet actions()}
			{#if !context.readOnly && deleted}
				<div class="flex items-center gap-2">
					<Button variant="outline" href={duplicateHref} data-testid="expense-view-duplicate">
						<Copy />
						{m('ExpenseView.duplicate')}
					</Button>
					{#if restorable}
						<Button onclick={restore} data-testid="expense-view-restore">
							<RotateCcw />
							{m('ExpenseView.restore')}
						</Button>
					{/if}
				</div>
			{:else if !context.readOnly}
				<div class="flex items-center gap-2">
					<Button href={expenseEditPath(store.groupId, expense.id)} data-testid="expense-view-edit">
						<Pencil />
						{m('ExpenseView.edit')}
					</Button>
					<DropdownMenu.DropdownMenu>
						<DropdownMenu.DropdownMenuTrigger>
							{#snippet child({ props })}
								<Button
									{...props}
									variant="outline"
									size="icon"
									aria-label={m('ExpenseView.more')}
									data-testid="expense-view-more"
								>
									<EllipsisVertical />
								</Button>
							{/snippet}
						</DropdownMenu.DropdownMenuTrigger>
						<DropdownMenu.DropdownMenuContent align="end">
							<DropdownMenu.DropdownMenuItem onSelect={() => goto(duplicateHref)}>
								<Copy />
								{m('ExpenseView.duplicate')}
							</DropdownMenu.DropdownMenuItem>
							<DropdownMenu.DropdownMenuItem
								variant="destructive"
								onSelect={() => (confirmDelete = true)}
							>
								<Trash2 />
								{m('ExpenseForm.DeletePopup.label')}
							</DropdownMenu.DropdownMenuItem>
						</DropdownMenu.DropdownMenuContent>
					</DropdownMenu.DropdownMenu>
				</div>
			{/if}
		{/snippet}
	</PageHeader>

	<div class="flex flex-col gap-4" data-testid="expense-view">
		{#if context.readOnly}
			<p class="rounded-xl border bg-card px-4 py-2.5 text-sm" data-testid="read-only-note">
				{m('GroupDeletion.editLocked')}
			</p>
		{/if}
		{#if deleted}
			<p
				class="flex items-center gap-2 rounded-xl border border-warning/40 bg-warning/10 px-4 py-2.5 text-sm"
				data-testid="deleted-note"
			>
				<Trash2 class="size-4 shrink-0" aria-hidden="true" />
				{restorable && purgeOn
					? m('ExpenseView.deletedNote', { date: formatPrefs.longDate(purgeOn) })
					: m('ExpenseView.deletedExpired')}
			</p>
		{/if}

		<SectionCard>
			<div class={cn('grid gap-4', expense.notes && 'sm:grid-cols-2')}>
				<div class="flex items-start gap-3">
					<CategoryIcon icon={categoryIcon(category?.key)} />
					<div class="min-w-0 flex-1">
						<p class="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
							{#if number}
								<span class="tabular-nums" data-testid="expense-number">{number}</span>
							{/if}
							<span>{category ? categoryLabel(category.key, category.name) : ''}</span>
							{#if expense.is_reimbursement}
								<span class="italic">{m('ExpenseForm.reimbursement')}</span>
							{/if}
							{#if mark}
								<span data-testid="pending-mark" data-status={mark.status}>
									<StatusChip
										status={mark.status === 'failed'
											? 'failed'
											: mark.status === 'conflict'
												? 'conflict'
												: 'pending'}
									/>
								</span>
							{/if}
							{#if expense.series}
								<StatusChip status="automatic" label={m('ExpenseCard.recurring')} />
							{/if}
						</p>
						<p class="mt-1 text-3xl" data-testid="expense-view-amount">
							<Money
								amount={expense.amount}
								{currency}
								bold={!expense.is_reimbursement}
								class={expense.is_reimbursement ? 'italic' : undefined}
							/>
						</p>
						{#if originalCurrency}
							<p class="text-sm text-muted-foreground" data-testid="expense-view-original">
								{m('ExpenseView.original', {
									amount: formatMoney(
										expense.original_amount,
										originalCurrency,
										formatPrefs.moneyOptions
									)
								})}
							</p>
						{/if}
						<dl class="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
							<dt class="text-muted-foreground">{m('ExpenseForm.date')}</dt>
							<dd>{formatPrefs.longDate(expense.expense_date)}</dd>
							<dt class="text-muted-foreground">
								{expense.amount > 0 ? m('ExpenseView.paidBy') : m('ExpenseView.receivedBy')}
							</dt>
							<dd data-testid="expense-view-payer">{nameOf(expense.paid_by)}</dd>
							{#if active}
								<dt class="text-muted-foreground">{m('ExpenseCard.yourBalance')}</dt>
								<dd data-testid="expense-view-balance">
									{#if balance}
										<Money amount={balance.total} {currency} bold colored />
									{:else}
										{m('ExpenseCard.notInvolved')}
									{/if}
								</dd>
							{/if}
						</dl>
					</div>
				</div>
				{#if expense.notes}
					<section
						class="min-w-0 border-t pt-4 sm:border-s sm:border-t-0 sm:ps-4 sm:pt-0"
						aria-labelledby="expense-notes"
						data-testid="expense-view-notes"
					>
						<h2 id="expense-notes" class="mb-1 text-sm font-semibold">
							{m('ExpenseForm.notesField.label')}
						</h2>
						<LinkedText text={expense.notes} class="text-sm" />
					</section>
				{/if}
			</div>
		</SectionCard>

		<SectionCard
			title={m('ExpenseForm.Expense.paidFor.title')}
			description={m('ExpenseView.splitHow', { mode: expense.split_mode })}
		>
			<ul class="-mx-1 divide-y" data-testid="expense-view-shares">
				{#each lines as line (line.participant)}
					<li class="flex items-center gap-3 px-1 py-2 text-sm">
						<span
							class={cn(
								'min-w-0 flex-1 truncate',
								line.participant === active?.id && 'font-semibold'
							)}
						>
							{line.participant === active?.id
								? m('ExpenseView.you', { name: line.name ?? m('Errors.someone') })
								: (line.name ?? m('Errors.someone'))}
						</span>
						{#if line.weight !== null}
							<span class="text-muted-foreground tabular-nums">{weightText(line.weight)}</span>
						{/if}
						<Money amount={line.amount} {currency} />
					</li>
				{/each}
			</ul>
		</SectionCard>

		{#if series}
			<p
				class="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border bg-card px-4 py-2.5 text-sm"
				data-testid="series-note"
			>
				<Repeat class="size-4 shrink-0 text-automatic" aria-hidden="true" />
				<span class="min-w-0 flex-1">{cadence}</span>
				<a
					class="font-medium underline underline-offset-2"
					href={occurrencesPath(store.groupId, series.id)}
				>
					{m('RecurringRow.actions.occurrences')}
				</a>
				<a
					class="font-medium underline underline-offset-2"
					href={seriesPath(store.groupId, series.id)}
				>
					{m('EditPage.manage')}
				</a>
			</p>
		{/if}

		{#if documents.length > 0}
			<SectionCard title={m('ExpenseDocuments.title')}>
				<ul
					class="grid grid-cols-[repeat(auto-fill,minmax(5rem,1fr))] gap-2"
					data-testid="documents"
				>
					{#each documents as doc, i (doc.id)}
						<li>
							<DocumentThumbnail {doc} index={i} onclick={() => view(i)} />
						</li>
					{/each}
				</ul>
			</SectionCard>
		{/if}

		{#if expense.external_id}
			<p class="text-sm text-muted-foreground" data-testid="external-reference">
				{m('ExpenseForm.externalReference')}: {expense.external_source
					? `${expense.external_source} · ${expense.external_id}`
					: expense.external_id}
			</p>
		{/if}

		{#if history.length > 0}
			<section aria-labelledby="expense-history">
				<h2
					id="expense-history"
					class="mb-1.5 px-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase"
				>
					{m('ExpenseView.history')}
				</h2>
				<ul class="divide-y rounded-xl border bg-card" data-testid="expense-view-history">
					{#each history as entry (entry.id)}
						<ActivityItem {entry} groupId={store.groupId} {currency} linkExpense={false} />
					{/each}
				</ul>
			</section>
		{/if}
	</div>

	<DocumentViewer bind:open={viewing} {documents} bind:index={viewIndex} />
	<ConfirmDialog
		bind:open={confirmDelete}
		title={m('ExpenseForm.DeletePopup.title')}
		description={m('ExpenseForm.deleteDescription', {
			date: formatPrefs.longDate(plannedPurgeDay(graceDays))
		})}
		confirmLabel={m('ExpenseForm.DeletePopup.label')}
		onConfirm={remove}
	/>
{:else if !store.ready}
	<Shimmer rows={4} class="h-14" />
{:else}
	<NotFound />
{/if}
