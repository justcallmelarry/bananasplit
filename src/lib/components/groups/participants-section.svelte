<script lang="ts">
	import { m, mTry } from '#lib/i18n/index.svelte.js';
	import { Check, Pencil, Plus, Trash2, UserCheck, UserX, X } from '@lucide/svelte';
	import { toast } from 'svelte-sonner';
	import {
		addParticipant,
		activateParticipant,
		deactivateParticipant,
		removeParticipant,
		renameParticipant
	} from '#lib/api/groups.js';
	import ConfirmDialog from '#lib/components/app/confirm-dialog.svelte';
	import OnlineOnly from '#lib/components/app/online-only.svelte';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import * as InputGroup from '#lib/components/ui/input-group/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import type { ParticipantRow } from '#lib/db/types.js';
	import { participantNote } from '#lib/groups/group-settings.js';
	import { GROUP_PARTICIPANTS } from '#lib/rules.js';
	import { participantNameSchema } from '#lib/schemas.js';
	import { errorStatus, isNetworkError, isRateLimited, pbFieldCodes } from '#lib/pb-errors.js';

	/**
	 * The participants of a group, one request per change so that two people editing at once keep
	 * each other's work. Anyone in the group may add, rename and remove; a participant with expenses
	 * or linked to an account stays, and a guest can be deactivated to leave them out of new expenses.
	 */
	let {
		groupId,
		participants,
		userId,
		withExpenses,
		onChanged
	}: {
		groupId: string;
		participants: readonly ParticipantRow[];
		userId: string;
		withExpenses: ReadonlySet<string>;
		/** Called after the server changed something, so the caller can refresh its copy. */
		onChanged: () => unknown | Promise<unknown>;
	} = $props();

	const uid = $props.id();
	const headingId = `${uid}-title`;
	const full = $derived(participants.length >= GROUP_PARTICIPANTS.max);

	let newName = $state('');
	let addError = $state<string | undefined>();
	let adding = $state(false);

	let editing = $state<string | null>(null);
	let draft = $state('');
	let editError = $state<string | undefined>();
	let saving = $state(false);

	let removing = $state<ParticipantRow | null>(null);
	let removeOpen = $state(false);

	function failure(err: unknown, removal = false): string {
		const code = Object.values(pbFieldCodes(err))[0];
		const args = { max: GROUP_PARTICIPANTS.max };
		const message = code
			? removal
				? mTry(`ParticipantsSection.removeErrors.${code}`)
				: mTry(`ParticipantsSection.errors.${code}`, args)
			: undefined;
		if (message) return message;
		if (isNetworkError(err)) return m('ParticipantsSection.errors.offline');
		if (errorStatus(err) === 404) return m('ParticipantsSection.errors.gone');
		if (isRateLimited(err)) return m('ParticipantsSection.errors.rateLimited');
		return m('ParticipantsSection.errors.failed');
	}

	function nameProblem(name: string): string | undefined {
		const parsed = participantNameSchema.safeParse({ name });
		if (parsed.success) return undefined;
		const code = parsed.error.issues[0]?.message ?? 'invalid';
		return (
			mTry(`ParticipantsSection.errors.${code}`, { max: GROUP_PARTICIPANTS.max }) ??
			m('ParticipantsSection.errors.invalid')
		);
	}

	async function add(event: SubmitEvent) {
		event.preventDefault();
		addError = nameProblem(newName);
		if (addError) return;
		adding = true;
		try {
			await addParticipant(groupId, newName);
			newName = '';
			await onChanged();
			toast.success(m('ParticipantsSection.added'));
		} catch (err) {
			addError = failure(err);
		} finally {
			adding = false;
		}
	}

	function startEdit(row: ParticipantRow) {
		editing = row.id;
		draft = row.name;
		editError = undefined;
	}

	async function saveEdit(event: SubmitEvent, row: ParticipantRow) {
		event.preventDefault();
		editError = nameProblem(draft);
		if (editError) return;
		if (draft.trim() === row.name) {
			editing = null;
			return;
		}
		saving = true;
		try {
			await renameParticipant(groupId, row.id, draft);
			editing = null;
			await onChanged();
			toast.success(m('ParticipantsSection.renamed'));
		} catch (err) {
			editError = failure(err);
		} finally {
			saving = false;
		}
	}

	let toggling = $state<string | null>(null);

	async function toggleActive(row: ParticipantRow) {
		toggling = row.id;
		try {
			if (row.inactive) {
				await activateParticipant(groupId, row.id);
				toast.success(m('ParticipantsSection.activated', { name: row.name }));
			} else {
				await deactivateParticipant(groupId, row.id);
				toast.success(m('ParticipantsSection.deactivated', { name: row.name }));
			}
			await onChanged();
		} catch (err) {
			toast.error(failure(err, true));
		} finally {
			toggling = null;
		}
	}

	function askToRemove(row: ParticipantRow) {
		removing = row;
		removeOpen = true;
	}

	async function confirmRemove() {
		const row = removing;
		if (!row) return;
		try {
			await removeParticipant(groupId, row.id);
		} catch (err) {
			throw new Error(failure(err, true));
		}
		toast.success(m('ParticipantsSection.removed', { name: row.name }));
		await onChanged();
	}
</script>

<section aria-labelledby={headingId}>
	<div class="flex flex-col gap-1 border-b px-4 py-3 sm:px-5">
		<h3 id={headingId} class="text-sm font-semibold">{m('ParticipantsSection.title')}</h3>
		<p class="text-sm text-muted-foreground">{m('ParticipantsSection.description')}</p>
	</div>
	<ul class="divide-y" aria-labelledby={headingId} data-testid="participants">
		{#each participants as row (row.id)}
			{@const note = participantNote(row, userId, withExpenses)}
			<li class="flex min-h-14 flex-col justify-center gap-1 py-1.5 ps-4 pe-1.5">
				{#if editing === row.id}
					<form class="flex items-center gap-2" onsubmit={(e) => saveEdit(e, row)} novalidate>
						<Input
							bind:value={draft}
							aria-label={m('ParticipantsSection.nameOf', { name: row.name })}
							aria-invalid={!!editError}
							autocomplete="off"
							class="flex-1"
						/>
						<OnlineOnly reason={m('ParticipantsSection.offline')}>
							{#snippet children({ disabled })}
								<Button
									type="submit"
									variant="ghost"
									size="icon"
									disabled={disabled || saving}
									aria-label={m('ParticipantsSection.save')}
								>
									<Check />
								</Button>
							{/snippet}
						</OnlineOnly>
						<Button
							type="button"
							variant="ghost"
							size="icon"
							aria-label={m('ParticipantsSection.cancel')}
							onclick={() => (editing = null)}
						>
							<X />
						</Button>
					</form>
					{#if editError}<p class="text-sm text-destructive" role="alert">{editError}</p>{/if}
				{:else}
					<div class="flex items-center gap-3">
						<p class="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
							<span class={['truncate font-medium', row.inactive && 'text-muted-foreground']}>
								{row.name}
							</span>
							{#if note}<Badge variant="outline">{note.label}</Badge>{/if}
							{#if row.inactive}<Badge variant="secondary">
									{m('ParticipantNote.inactive')}
								</Badge>{/if}
						</p>
						<OnlineOnly reason={m('ParticipantsSection.offline')}>
							{#snippet children({ disabled })}
								<Button
									variant="ghost"
									size="icon"
									{disabled}
									aria-label={m('ParticipantsSection.rename', { name: row.name })}
									onclick={() => startEdit(row)}
								>
									<Pencil />
								</Button>
								<Button
									variant="ghost"
									size="icon"
									disabled={disabled || toggling === row.id || (!row.inactive && !!row.user)}
									aria-label={row.inactive
										? m('ParticipantsSection.activate', { name: row.name })
										: m('ParticipantsSection.deactivate', { name: row.name })}
									title={row.inactive
										? m('ParticipantsSection.activateHint', { name: row.name })
										: row.user
											? m('ParticipantNote.linked')
											: m('ParticipantsSection.deactivateHint', { name: row.name })}
									onclick={() => toggleActive(row)}
								>
									{#if row.inactive}<UserCheck />{:else}<UserX />{/if}
								</Button>
								<Button
									variant="ghost"
									size="icon"
									disabled={disabled || !!note?.keepReason}
									aria-label={m('ParticipantsSection.remove', { name: row.name })}
									onclick={() => askToRemove(row)}
								>
									<Trash2 />
								</Button>
							{/snippet}
						</OnlineOnly>
					</div>
					{#if note?.keepReason}
						<p class="pe-2 text-xs text-muted-foreground">{note.keepReason}</p>
					{/if}
				{/if}
			</li>
		{/each}
	</ul>

	<form class="flex flex-col gap-2 border-t p-4 sm:p-5" onsubmit={add} novalidate>
		<label class="text-sm font-medium" for="new-participant">
			{m('ParticipantsSection.addLabel')}
		</label>
		<InputGroup.Root data-disabled={full || undefined}>
			<InputGroup.Input
				id="new-participant"
				bind:value={newName}
				autocomplete="off"
				aria-invalid={!!addError}
				aria-describedby={addError ? 'new-participant-error' : undefined}
				disabled={full}
				oninput={() => (addError = undefined)}
			/>
			<InputGroup.Addon align="inline-end">
				<OnlineOnly reason={m('ParticipantsSection.offline')}>
					{#snippet children({ disabled })}
						<InputGroup.Button
							type="submit"
							size="icon-sm"
							disabled={disabled || adding || full}
							aria-label={m('GroupForm.Participants.add')}
						>
							{#if adding}<Spinner />{:else}<Plus />{/if}
						</InputGroup.Button>
					{/snippet}
				</OnlineOnly>
			</InputGroup.Addon>
		</InputGroup.Root>
		{#if addError}
			<p id="new-participant-error" class="text-sm text-destructive" role="alert">{addError}</p>
		{/if}
		{#if full}
			<p class="text-sm text-muted-foreground">
				{m('ParticipantsEditor.full', { max: GROUP_PARTICIPANTS.max })}
			</p>
		{/if}
	</form>
</section>

<ConfirmDialog
	bind:open={removeOpen}
	title={removing ? m('ParticipantsSection.removeTitle', { name: removing.name }) : ''}
	description={m('ParticipantsSection.removeDescription')}
	confirmLabel={m('ParticipantsSection.removeConfirm')}
	onConfirm={confirmRemove}
/>
