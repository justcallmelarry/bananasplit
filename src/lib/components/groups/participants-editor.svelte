<script lang="ts" module>
	import { m } from '#lib/i18n/index.svelte.js';
	export type ParticipantRow = {
		/** Stable across reordering, so focus, errors and `me` follow the row. */
		key: string;
		/** The record id when editing an existing group. */
		id?: string;
		name: string;
	};

	let keyCounter = 0;
	export function participantRow(name = '', id?: string): ParticipantRow {
		return { key: `p${++keyCounter}`, id, name };
	}
</script>

<script lang="ts">
	import { ArrowDown, ArrowUp, Plus, Trash2 } from '@lucide/svelte';
	import { tick } from 'svelte';
	import InlineError from '#lib/components/app/inline-error.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import * as RadioGroup from '#lib/components/ui/radio-group/index.js';
	import { GROUP_PARTICIPANTS } from '#lib/rules.js';

	/**
	 * The participant list of a group form. With `meKey` bound, each row has a "this is me" radio.
	 * `errorAt(i)` is the message for row i; `error` is one for the list as a whole.
	 */
	let {
		rows = $bindable(),
		meKey = $bindable(),
		errorAt,
		error
	}: {
		rows: ParticipantRow[];
		meKey?: string;
		errorAt: (index: number) => string | undefined;
		error?: string;
	} = $props();

	const withMe = $derived(meKey !== undefined);
	async function focusRow(key: string | undefined) {
		await tick();
		if (key) document.getElementById(`${key}-name`)?.focus();
	}

	function add() {
		const row = participantRow();
		rows = [...rows, row];
		focusRow(row.key);
	}

	function remove(index: number) {
		const [removed] = rows.splice(index, 1);
		rows = [...rows];
		if (removed.key === meKey) meKey = rows[0]?.key ?? '';
		focusRow(rows[Math.min(index, rows.length - 1)]?.key);
	}

	function move(index: number, by: -1 | 1) {
		const next = [...rows];
		[next[index], next[index + by]] = [next[index + by], next[index]];
		rows = next;
	}
</script>

{#snippet row(participant: ParticipantRow, i: number)}
	{@const rowError = errorAt(i)}
	<li class="flex flex-col gap-1">
		<div class="flex items-center gap-2">
			{#if withMe}
				<RadioGroup.Item
					value={participant.key}
					aria-label={m('ParticipantsEditor.isMe', {
						name: participant.name || m('ParticipantsEditor.thisParticipant')
					})}
				/>
			{/if}
			<Input
				id="{participant.key}-name"
				bind:value={participant.name}
				aria-label={m('ParticipantsEditor.name', { n: i + 1 })}
				aria-invalid={!!rowError}
				aria-describedby={rowError ? `${participant.key}-error` : undefined}
				autocomplete="off"
				class="flex-1"
			/>
			<Button
				variant="ghost"
				size="icon"
				aria-label={m('ParticipantsEditor.up', {
					name: participant.name || m('ParticipantsEditor.unnamed')
				})}
				disabled={i === 0}
				onclick={() => move(i, -1)}
			>
				<ArrowUp />
			</Button>
			<Button
				variant="ghost"
				size="icon"
				aria-label={m('ParticipantsEditor.down', {
					name: participant.name || m('ParticipantsEditor.unnamed')
				})}
				disabled={i === rows.length - 1}
				onclick={() => move(i, 1)}
			>
				<ArrowDown />
			</Button>
			<Button
				variant="ghost"
				size="icon"
				aria-label={m('ParticipantsEditor.remove', {
					name: participant.name || m('ParticipantsEditor.unnamed')
				})}
				disabled={rows.length === 1}
				onclick={() => remove(i)}
			>
				<Trash2 />
			</Button>
		</div>
		{#if rowError}
			<p id="{participant.key}-error" class="text-sm text-destructive" class:ps-6={withMe}>
				{rowError}
			</p>
		{/if}
	</li>
{/snippet}

<fieldset class="flex flex-col gap-3">
	<legend class="mb-1 text-sm font-medium">{m('GroupForm.Participants.title')}</legend>
	{#if withMe}
		<p class="-mt-1 text-sm text-muted-foreground">{m('ParticipantsEditor.meHint')}</p>
		<RadioGroup.Root bind:value={meKey}>
			<ul class="flex flex-col gap-2">
				{#each rows as participant, i (participant.key)}
					{@render row(participant, i)}
				{/each}
			</ul>
		</RadioGroup.Root>
	{:else}
		<ul class="flex flex-col gap-2">
			{#each rows as participant, i (participant.key)}
				{@render row(participant, i)}
			{/each}
		</ul>
	{/if}
	{#if error}<InlineError message={error} />{/if}
	<div class="flex flex-wrap items-center gap-3">
		<Button variant="outline" onclick={add} disabled={rows.length >= GROUP_PARTICIPANTS.max}>
			<Plus />
			{m('GroupForm.Participants.add')}
		</Button>
		{#if rows.length >= GROUP_PARTICIPANTS.max}
			<span class="text-sm text-muted-foreground">
				{m('ParticipantsEditor.full', { max: GROUP_PARTICIPANTS.max })}
			</span>
		{/if}
	</div>
</fieldset>
