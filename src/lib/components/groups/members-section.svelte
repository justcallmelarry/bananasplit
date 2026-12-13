<script lang="ts">
	import { i18n, m, mTry } from '#lib/i18n/index.svelte.js';
	import { Crown, Ellipsis, Link2, Link2Off, UserMinus } from '@lucide/svelte';
	import { toast } from 'svelte-sonner';
	import {
		linkParticipant,
		removeMember,
		transferOwnership,
		unlinkParticipant
	} from '#lib/api/members.js';
	import ConfirmDialog from '#lib/components/app/confirm-dialog.svelte';
	import SectionCard from '#lib/components/app/section-card.svelte';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import { connectivity } from '#lib/connectivity/connectivity.svelte.js';
	import type { ActivityRow, GroupRow, ParticipantRow } from '#lib/db/types.js';
	import { formatAgo } from '#lib/format.js';
	import {
		buildMemberRows,
		memberActions,
		memberErrorMessage,
		type MemberAction,
		type MemberRow
	} from '#lib/groups/members.js';
	import LinkParticipantDialog from './link-participant-dialog.svelte';

	/**
	 * The members of a group with who they are in it, and what the signed-in user may do about
	 * it. Members who leave or are removed stay in the group as guests, so expenses are kept.
	 */
	let {
		group,
		participants,
		activities = [],
		userId,
		onChanged
	}: {
		group: Pick<GroupRow, 'id' | 'members' | 'owner'>;
		participants: readonly ParticipantRow[];
		/** The mirrored activity log, which says when each member last did something. */
		activities?: readonly Pick<ActivityRow, 'user' | 'time'>[];
		userId: string;
		/** Called after the server changed something, so the caller can refresh its copy. */
		onChanged: () => unknown | Promise<unknown>;
	} = $props();

	const viewerIsOwner = $derived(group.owner === userId);
	const rows = $derived(buildMemberRows({ group, participants, userId, activities }));
	const guests = $derived(participants.filter((p) => !p.user));
	const offline = $derived(!connectivity.online);
	const now = Date.now();

	type Pending = { kind: 'remove' | 'makeOwner' | 'unlink'; row: MemberRow };
	let pending = $state<Pending | null>(null);
	let confirmOpen = $state(false);
	let linking = $state<MemberRow | null>(null);
	let linkOpen = $state(false);

	const nameOf = (row: MemberRow) => row.name ?? m('MembersSection.unnamed');

	function choose(action: MemberAction, row: MemberRow) {
		if (action === 'link') {
			linking = row;
			linkOpen = true;
			return;
		}
		pending = { kind: action === 'makeOwner' ? 'makeOwner' : action, row };
		confirmOpen = true;
	}

	async function confirm() {
		if (!pending) return;
		const { kind, row } = pending;
		const failed =
			kind === 'remove'
				? m('MembersSection.remove.failed')
				: kind === 'makeOwner'
					? m('MembersSection.makeOwner.failed')
					: m('MembersSection.unlink.failed');
		try {
			if (kind === 'remove') await removeMember(group.id, row.userId);
			else if (kind === 'makeOwner') await transferOwnership(group.id, row.userId);
			else if (row.participantId) await unlinkParticipant(group.id, row.participantId);
		} catch (err) {
			throw new Error(memberErrorMessage(err, failed));
		}
		toast.success(
			kind === 'remove'
				? m('MembersSection.remove.done', { name: nameOf(row) })
				: kind === 'makeOwner'
					? m('MembersSection.makeOwner.done', { name: nameOf(row) })
					: m('MembersSection.unlink.done')
		);
		await onChanged();
	}

	async function link(participantId: string) {
		if (!linking) return;
		try {
			await linkParticipant(group.id, participantId, linking.isYou ? undefined : linking.userId);
		} catch (err) {
			throw new Error(memberErrorMessage(err, m('MembersSection.link.failed')));
		}
		toast.success(m('MembersSection.link.done'));
		await onChanged();
	}

	const labelFor = (action: MemberAction, row: MemberRow) =>
		action === 'unlink' && row.isYou
			? m('MembersSection.actions.unlinkSelf')
			: m(`MembersSection.actions.${action}`);
</script>

<SectionCard
	title={m('MembersSection.title')}
	description={offline ? m('MembersSection.offline') : m('MembersSection.description')}
>
	<ul class="divide-y rounded-xl border bg-card" aria-label={m('MembersSection.title')}>
		{#each rows as row (row.userId)}
			{@const actions = memberActions(row, viewerIsOwner, guests.length > 0)}
			<li class="flex min-h-14 items-center gap-3 py-1.5 ps-4 pe-1.5">
				<div class="min-w-0 flex-1">
					<p class="flex flex-wrap items-center gap-x-2 gap-y-1">
						<span class={row.name ? 'truncate font-medium' : 'truncate text-muted-foreground'}>
							{row.name ?? m('MembersSection.noParticipant')}
						</span>
						{#if row.isOwner}<Badge variant="secondary">
								<Crown />
								{m('MembersSection.owner')}
							</Badge>{/if}
						{#if row.isYou}<Badge variant="outline">{m('MembersSection.you')}</Badge>{/if}
					</p>
					<p class="text-xs text-muted-foreground" data-testid="last-active">
						{row.lastActiveAt === null
							? m('MembersSection.noActivity')
							: m('MembersSection.lastActive', {
									ago: formatAgo(row.lastActiveAt, now, i18n.locale)
								})}
					</p>
				</div>
				{#if actions.length}
					<DropdownMenu.DropdownMenu>
						<DropdownMenu.DropdownMenuTrigger>
							{#snippet child({ props })}
								<Button
									{...props}
									variant="ghost"
									size="icon"
									aria-label={m('MembersSection.menu', { name: row.name ?? row.userId })}
								>
									<Ellipsis />
								</Button>
							{/snippet}
						</DropdownMenu.DropdownMenuTrigger>
						<DropdownMenu.DropdownMenuContent align="end" class="w-56">
							{#each actions as action (action)}
								<DropdownMenu.DropdownMenuItem
									variant={action === 'remove' ? 'destructive' : 'default'}
									disabled={offline}
									onSelect={() => choose(action, row)}
								>
									{#if action === 'makeOwner'}<Crown />
									{:else if action === 'remove'}<UserMinus />
									{:else if action === 'unlink'}<Link2Off />
									{:else}<Link2 />{/if}
									{labelFor(action, row)}
								</DropdownMenu.DropdownMenuItem>
							{/each}
						</DropdownMenu.DropdownMenuContent>
					</DropdownMenu.DropdownMenu>
				{/if}
			</li>
		{/each}
	</ul>
</SectionCard>

<ConfirmDialog
	bind:open={confirmOpen}
	title={pending
		? pending.kind === 'remove'
			? m('MembersSection.remove.title', { name: nameOf(pending.row) })
			: pending.kind === 'makeOwner'
				? m('MembersSection.makeOwner.title', { name: nameOf(pending.row) })
				: pending.row.isYou
					? m('MembersSection.unlink.titleYou')
					: m('MembersSection.unlink.title', { name: nameOf(pending.row) })
		: ''}
	description={pending
		? pending.kind === 'remove'
			? m('MembersSection.remove.description', {
					name: nameOf(pending.row),
					guest: pending.row.participantId !== null ? 'yes' : 'no'
				})
			: pending.kind === 'makeOwner'
				? m('MembersSection.makeOwner.description')
				: pending.row.isYou
					? m('MembersSection.unlink.descriptionYou', { name: nameOf(pending.row) })
					: m('MembersSection.unlink.description', { name: nameOf(pending.row) })
		: ''}
	confirmLabel={pending ? m(`MembersSection.${pending.kind}.confirm`) : ''}
	variant={pending?.kind === 'remove' ? 'destructive' : 'default'}
	onConfirm={confirm}
/>

<LinkParticipantDialog
	bind:open={linkOpen}
	memberName={linking?.name ?? null}
	isYou={linking?.isYou ?? false}
	{guests}
	onConfirm={link}
/>
