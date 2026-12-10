<script lang="ts">
	import type { ExpenseRow } from '#lib/db/types.js';
	import { conflictRows, type ConflictLookup } from '#lib/outbox/conflict-view.js';
	import type { OutboxOp } from '#lib/outbox/types.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { cn } from '#lib/utils.js';

	type Choice = 'keep-mine' | 'take-theirs' | 'restore-as-new';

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

	const t = {
		staleTitle: 'Someone changed this expense too',
		staleDescription:
			'You and someone else both changed it. Choose which version to keep. Highlighted rows differ.',
		deletedTitle: 'Someone deleted this expense',
		deletedDescription:
			'You edited an expense that has since been deleted. You can add your version back as a new expense, or let it go.',
		mine: 'Mine',
		theirs: 'Theirs',
		keepMine: 'Keep mine',
		takeTheirs: 'Take theirs',
		edit: 'Edit',
		restore: 'Restore as new expense',
		discard: 'Discard my change',
		deletedBody: 'This expense no longer exists on the server.',
		same: 'Same'
	};

	let busy = $state(false);
	const conflict = $derived(op?.conflict ?? null);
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
				<Dialog.Title>{t.staleTitle}</Dialog.Title>
				<Dialog.Description>{t.staleDescription}</Dialog.Description>
			</Dialog.Header>
			<div class="overflow-x-auto rounded-lg border" data-testid="conflict-table">
				<table class="w-full text-left text-sm">
					<thead class="bg-muted text-xs text-muted-foreground uppercase">
						<tr>
							<th class="px-3 py-2 font-medium"><span class="sr-only">Field</span></th>
							<th class="px-3 py-2 font-medium">{t.mine}</th>
							<th class="px-3 py-2 font-medium">{t.theirs}</th>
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
					{t.edit}
				</Button>
				<Button variant="outline" disabled={busy} onclick={() => choose('take-theirs')}>
					{t.takeTheirs}
				</Button>
				<Button disabled={busy} onclick={() => choose('keep-mine')}>{t.keepMine}</Button>
			</Dialog.Footer>
		{:else if conflict?.kind === 'deleted'}
			<Dialog.Header>
				<Dialog.Title>{t.deletedTitle}</Dialog.Title>
				<Dialog.Description>{t.deletedDescription}</Dialog.Description>
			</Dialog.Header>
			{#if mine}
				<p class="rounded-lg border bg-muted px-3 py-2 text-sm">
					<span class="font-medium">{mine.title}</span>
					<span class="text-muted-foreground"> · {t.deletedBody}</span>
				</p>
			{/if}
			<Dialog.Footer class="flex-col gap-2 sm:flex-row sm:justify-end">
				<Button variant="outline" disabled={busy} onclick={() => choose('take-theirs')}>
					{t.discard}
				</Button>
				<Button disabled={busy} onclick={() => choose('restore-as-new')}>{t.restore}</Button>
			</Dialog.Footer>
		{/if}
	</Dialog.Content>
</Dialog.Root>
