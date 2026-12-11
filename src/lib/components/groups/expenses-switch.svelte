<script lang="ts">
	import { Receipt, Repeat } from '@lucide/svelte';
	import { recurringPath, tabPath } from '#lib/groups/shell.js';
	import { cn } from '#lib/utils.js';

	/** "Expenses | Recurring": the two views of the Expenses tab, with the active series count. */
	let {
		groupId,
		active,
		activeSeries
	}: { groupId: string; active: 'expenses' | 'recurring'; activeSeries: number } = $props();

	const t = {
		label: 'Expense views',
		expenses: 'Expenses',
		recurring: 'Recurring',
		count: (n: number) => `${n} active`
	};

	const link =
		'touch-target inline-flex h-9 items-center justify-center gap-1.5 rounded-md border border-transparent px-3 text-sm font-medium whitespace-nowrap transition-colors focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-1 focus-visible:outline-ring';
</script>

<nav aria-label={t.label}>
	<ul class="inline-flex gap-1 rounded-lg bg-muted p-[3px]">
		<li>
			<a
				href={tabPath(groupId, 'expenses')}
				aria-current={active === 'expenses' ? 'page' : undefined}
				class={cn(
					link,
					active === 'expenses'
						? 'bg-background text-foreground shadow-sm'
						: 'text-muted-foreground hover:text-foreground'
				)}
			>
				<Receipt class="size-4" aria-hidden="true" />
				{t.expenses}
			</a>
		</li>
		<li>
			<a
				href={recurringPath(groupId)}
				aria-current={active === 'recurring' ? 'page' : undefined}
				class={cn(
					link,
					active === 'recurring'
						? 'bg-background text-foreground shadow-sm'
						: 'text-muted-foreground hover:text-foreground'
				)}
			>
				<Repeat class="size-4" aria-hidden="true" />
				{t.recurring}
				{#if activeSeries > 0}
					<span
						class="min-w-5 rounded-full bg-primary px-1.5 text-center text-xs font-semibold text-primary-foreground"
						data-testid="active-series-count"
					>
						{activeSeries}
						<span class="sr-only">{t.count(activeSeries)}</span>
					</span>
				{/if}
			</a>
		</li>
	</ul>
</nav>
