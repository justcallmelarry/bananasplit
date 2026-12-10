<script lang="ts">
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
	import type { GroupRow, ParticipantRow } from '#lib/db/types.js';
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
		userId,
		onChanged
	}: {
		group: Pick<GroupRow, 'id' | 'members' | 'owner'>;
		participants: readonly ParticipantRow[];
		userId: string;
		/** Called after the server changed something, so the caller can refresh its copy. */
		onChanged: () => unknown | Promise<unknown>;
	} = $props();

	const t = {
		title: 'Members',
		description: 'People with an account in this group. Their expenses stay when they leave.',
		offline: "You're offline. Changing members needs a connection.",
		noParticipant: 'No participant yet',
		owner: 'Owner',
		you: 'You',
		menu: (name: string) => `Actions for ${name}`,
		unnamed: 'this member',
		actions: {
			makeOwner: 'Make owner',
			remove: 'Remove from group',
			unlink: 'Unlink participant',
			unlinkSelf: 'Change who I am',
			link: 'Link participant'
		},
		remove: {
			title: (name: string) => `Remove ${name}?`,
			description: (name: string, guest: boolean) =>
				`${name} loses access to this group. Their expenses stay${guest ? `, and ${name} remains in the group as a guest` : ''}, so balances do not change. They can rejoin with an invite link.`,
			confirm: 'Remove',
			done: (name: string) => `${name} was removed`,
			failed: "Couldn't remove the member. Try again."
		},
		makeOwner: {
			title: (name: string) => `Make ${name} the owner?`,
			description:
				'The owner can remove members, make a new invite link and hand the group over. You stay a member, but lose these rights.',
			confirm: 'Make owner',
			done: (name: string) => `${name} is now the owner`,
			failed: "Couldn't change the owner. Try again."
		},
		unlink: {
			title: (name: string, isYou: boolean) =>
				isYou ? 'Change who you are?' : `Unlink ${name}'s account?`,
			description: (name: string, isYou: boolean) =>
				isYou
					? `You stay in the group. ${name} becomes a guest with all their expenses, and you choose who you are again.`
					: `${name} stays in the group as a guest with all their expenses. The member keeps access, with no participant until they or you pick one.`,
			confirm: 'Unlink',
			done: 'Participant unlinked',
			failed: "Couldn't unlink the participant. Try again."
		},
		link: {
			done: 'Participant linked',
			failed: "Couldn't link the participant. Try again."
		}
	};

	const viewerIsOwner = $derived(group.owner === userId);
	const rows = $derived(buildMemberRows({ group, participants, userId }));
	const guests = $derived(participants.filter((p) => !p.user));
	const offline = $derived(!connectivity.online);

	type Pending = { kind: 'remove' | 'makeOwner' | 'unlink'; row: MemberRow };
	let pending = $state<Pending | null>(null);
	let confirmOpen = $state(false);
	let linking = $state<MemberRow | null>(null);
	let linkOpen = $state(false);

	const nameOf = (row: MemberRow) => row.name ?? t.unnamed;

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
		const text = t[kind];
		try {
			if (kind === 'remove') await removeMember(group.id, row.userId);
			else if (kind === 'makeOwner') await transferOwnership(group.id, row.userId);
			else if (row.participantId) await unlinkParticipant(group.id, row.participantId);
		} catch (err) {
			throw new Error(memberErrorMessage(err, text.failed));
		}
		toast.success(typeof text.done === 'function' ? text.done(nameOf(row)) : text.done);
		await onChanged();
	}

	async function link(participantId: string) {
		if (!linking) return;
		try {
			await linkParticipant(group.id, participantId, linking.isYou ? undefined : linking.userId);
		} catch (err) {
			throw new Error(memberErrorMessage(err, t.link.failed));
		}
		toast.success(t.link.done);
		await onChanged();
	}

	const labelFor = (action: MemberAction, row: MemberRow) =>
		action === 'unlink' && row.isYou ? t.actions.unlinkSelf : t.actions[action];
</script>

<SectionCard title={t.title} description={offline ? t.offline : t.description}>
	<ul class="divide-y rounded-xl border bg-card" aria-label={t.title}>
		{#each rows as row (row.userId)}
			{@const actions = memberActions(row, viewerIsOwner, guests.length > 0)}
			<li class="flex min-h-14 items-center gap-3 py-1.5 pr-1.5 pl-4">
				<p class="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
					<span class={row.name ? 'truncate font-medium' : 'truncate text-muted-foreground'}>
						{row.name ?? t.noParticipant}
					</span>
					{#if row.isOwner}<Badge variant="secondary"><Crown /> {t.owner}</Badge>{/if}
					{#if row.isYou}<Badge variant="outline">{t.you}</Badge>{/if}
				</p>
				{#if actions.length}
					<DropdownMenu.DropdownMenu>
						<DropdownMenu.DropdownMenuTrigger>
							{#snippet child({ props })}
								<Button
									{...props}
									variant="ghost"
									size="icon"
									aria-label={t.menu(row.name ?? row.userId)}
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
			? t.remove.title(nameOf(pending.row))
			: pending.kind === 'makeOwner'
				? t.makeOwner.title(nameOf(pending.row))
				: t.unlink.title(nameOf(pending.row), pending.row.isYou)
		: ''}
	description={pending
		? pending.kind === 'remove'
			? t.remove.description(nameOf(pending.row), pending.row.participantId !== null)
			: pending.kind === 'makeOwner'
				? t.makeOwner.description
				: t.unlink.description(nameOf(pending.row), pending.row.isYou)
		: ''}
	confirmLabel={pending ? t[pending.kind].confirm : ''}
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
