<script lang="ts">
	import { m } from '#lib/i18n/index.svelte.js';
	import type { ExpenseRow } from '#lib/db/types.js';
	import { config } from '#lib/config.svelte.js';
	import { formatPrefs } from '#lib/format-prefs.svelte.js';
	import { purgeDay } from '#lib/groups/deleted-expenses.js';
	import { conflictRows, type ConflictLookup } from '#lib/outbox/conflict-view.js';
	import type { OutboxOp } from '#lib/outbox/types.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { cn } from '#lib/utils.js';

	type Choice = 'keep-mine' | 'take-theirs' | 'restore-as-new' | 'restore-and-keep-mine';

	let {
		open = $bindable(false),
		op,
		mine,
		lookup,
		editHref,
		onResolve,
		onEdit
	}: {
		open?: boolean;
		op: OutboxOp | undefined;
		/** The expense as this device shows it, with the change applied. */
		mine: ExpenseRow | undefined;
		lookup: ConflictLookup;
		editHref: string;
		onResolve: (choice: Choice) => void | Promise<void>;
		/** The user is leaving for the form; whatever opened this dialog should get out of the way. */
		onEdit?: () => void;
	} = $props();

	let busy = $state(false);
	const conflict = $derived(op?.conflict ?? null);
	/** The deleted expense while it can still be restored (bananasplit#177). */
	const restorable = $derived(conflict?.kind === 'deleted' ? conflict.theirs : undefined);
	const purgeOn = $derived(
		restorable ? purgeDay(restorable, config.current.expenseDeletionGraceDays) : ''
	);
	const rows = $derived(
		conflict?.kind === 'stale' && mine ? conflictRows(mine, conflict.theirs, lookup) : []
	);

	async function choose(choice: Choice) {
		busy = true;
		try {
			await onResolve(choice);
			open = false;
		} finally {
			busy = false;
		}
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-2xl" data-testid="conflict-dialog">
		{#if conflict?.kind === 'stale'}
			<Dialog.Header>
				<Dialog.Title>{m('ConflictDialog.staleTitle')}</Dialog.Title>
				<Dialog.Description>{m('ConflictDialog.staleDescription')}</Dialog.Description>
			</Dialog.Header>
			<div class="overflow-x-auto rounded-lg border" data-testid="conflict-table">
				<table class="w-full text-start text-sm">
					<thead class="bg-muted text-xs text-muted-foreground uppercase">
						<tr>
							<th class="px-3 py-2 font-medium">
								<span class="sr-only">{m('ConflictDialog.field')}</span>
							</th>
							<th class="px-3 py-2 font-medium">{m('ConflictDialog.mine')}</th>
							<th class="px-3 py-2 font-medium">{m('ConflictDialog.theirs')}</th>
						</tr>
					</thead>
					<tbody class="divide-y">
						{#each rows as row (row.field)}
							<tr data-changed={row.changed} data-field={row.field}>
								<th scope="row" class="px-3 py-2 font-medium whitespace-nowrap">{row.label}</th>
								<td class={cn('px-3 py-2', row.changed && 'bg-warning/15 font-medium')}>
									{row.mine || '—'}
								</td>
								<td class={cn('px-3 py-2', row.changed && 'bg-warning/15 font-medium')}>
									{row.theirs || '—'}
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
			<Dialog.Footer class="flex-col gap-2 sm:flex-row sm:justify-end">
				<Button
					variant="outline"
					disabled={busy}
					href={editHref}
					onclick={() => {
						open = false;
						onEdit?.();
					}}
				>
					{m('ConflictDialog.edit')}
				</Button>
				<Button variant="outline" disabled={busy} onclick={() => choose('take-theirs')}>
					{m('ConflictDialog.takeTheirs')}
				</Button>
				<Button disabled={busy} onclick={() => choose('keep-mine')}>
					{m('ConflictDialog.keepMine')}
				</Button>
			</Dialog.Footer>
		{:else if conflict?.kind === 'deleted'}
			<Dialog.Header>
				<Dialog.Title>{m('ConflictDialog.deletedTitle')}</Dialog.Title>
				<Dialog.Description>
					{restorable
						? m('ConflictDialog.softDeletedDescription')
						: m('ConflictDialog.deletedDescription')}
				</Dialog.Description>
			</Dialog.Header>
			{#if mine}
				<p class="rounded-lg border bg-muted px-3 py-2 text-sm">
					<span class="font-medium">{mine.title}</span>
					<span class="text-muted-foreground">
						·
						{restorable && purgeOn
							? m('ConflictDialog.softDeletedBody', { date: formatPrefs.longDate(purgeOn) })
							: m('ConflictDialog.deletedBody')}
					</span>
				</p>
			{/if}
			<Dialog.Footer class="flex-col gap-2 sm:flex-row sm:justify-end">
				<Button variant="outline" disabled={busy} onclick={() => choose('take-theirs')}>
					{m('ConflictDialog.discard')}
				</Button>
				<Button
					variant={restorable ? 'outline' : 'default'}
					disabled={busy}
					onclick={() => choose('restore-as-new')}
				>
					{m('ConflictDialog.restore')}
				</Button>
				{#if restorable}
					<Button disabled={busy} onclick={() => choose('restore-and-keep-mine')}>
						{m('ConflictDialog.restoreAndKeep')}
					</Button>
				{/if}
			</Dialog.Footer>
		{/if}
	</Dialog.Content>
</Dialog.Root>
