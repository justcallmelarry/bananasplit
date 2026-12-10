<script lang="ts">
	import { goto } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import { leaveGroup, updateGroup } from '#lib/api/groups.js';
	import { auth } from '#lib/auth.svelte.js';
	import ConfirmDialog from '#lib/components/app/confirm-dialog.svelte';
	import OnlineOnly from '#lib/components/app/online-only.svelte';
	import SectionCard from '#lib/components/app/section-card.svelte';
	import GroupForm, {
		type GroupFormInitial,
		type GroupFormSubmit
	} from '#lib/components/groups/group-form.svelte';
	import InviteLink from '#lib/components/groups/invite-link.svelte';
	import MembersSection from '#lib/components/groups/members-section.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { memberErrorMessage } from '#lib/groups/members.js';
	import { repo } from '#lib/repo/index.js';
	import { getGroupContext } from '#lib/groups/group-context.svelte.js';
	import { participantNote, participantsWithExpenses } from '#lib/groups/group-settings.js';
	import { isNetworkError, isRateLimited, pbFieldCodes } from '#lib/pb-errors.js';

	const t = {
		formTitle: 'Group',
		save: 'Save changes',
		saved: 'Group saved',
		network: "Couldn't reach the server. Saving a group needs a connection.",
		rateLimited: 'Too many requests. Wait a moment and try again.',
		failed: "Couldn't save the group. Try again.",
		currencyWarning:
			'Changing the currency does not convert existing expenses. Their amounts stay as entered and are shown in the new currency.',
		leave: {
			title: 'Leave group',
			description:
				'You lose access to this group. Your expenses stay, and your participant remains in the group as a guest. You can rejoin with an invite link.',
			ownerDescription:
				'You own this group. Make another member the owner before you leave: use the menu next to their name in Members.',
			button: 'Leave group',
			offline: 'Leaving a group needs a connection.',
			confirmTitle: (name: string) => `Leave ${name}?`,
			confirm: 'Leave group',
			failed: "Couldn't leave the group. Try again."
		}
	};

	const context = getGroupContext();
	const store = $derived(context.store);
	const group = $derived(context.group);
	const participants = $derived(context.participants);
	const withExpenses = $derived(participantsWithExpenses(store.expenses));
	const userId = $derived(auth.user?.id ?? '');
	const hasExpenses = $derived(store.expenses.length > 0);

	const isOwner = $derived(group?.owner === userId);
	let leaveOpen = $state(false);

	async function leave() {
		if (!group) return;
		try {
			await leaveGroup(group.id);
		} catch (err) {
			throw new Error(memberErrorMessage(err, t.leave.failed));
		}
		// Navigate first: refreshing the overview removes the group the layout is showing.
		await goto('/groups');
		void repo.groups.refresh();
	}

	// Remounting the form after a save gives every new participant its id.
	let formVersion = $state(0);

	function initialValues(): GroupFormInitial | null {
		if (!group) return null;
		return {
			name: group.name,
			information: group.information,
			currency: group.currency,
			currencyCode: group.currency_code,
			participants: participants.map(({ id, name }) => ({ id, name }))
		};
	}

	const submit: GroupFormSubmit = async (values) => {
		if (!group) return;
		try {
			await updateGroup(group.id, values);
		} catch (err) {
			const codes = pbFieldCodes(err);
			if (Object.keys(codes).length) return codes;
			if (isNetworkError(err)) toast.error(t.network);
			else if (isRateLimited(err)) toast.error(t.rateLimited);
			else toast.error(t.failed);
			return;
		}
		await store.refresh();
		formVersion++;
		toast.success(t.saved);
	};
</script>

<svelte:head><title>Settings · bananasplit</title></svelte:head>

{#if group}
	{@const initial = initialValues()}
	<div class="flex flex-col gap-6">
		<SectionCard title={t.formTitle}>
			{#key formVersion}
				{#if initial}
					<GroupForm
						{initial}
						submitLabel={t.save}
						onsubmit={submit}
						currencyWarning={hasExpenses ? t.currencyWarning : undefined}
						noteFor={(row) =>
							participantNote(
								row.id ? participants.find((p) => p.id === row.id) : undefined,
								userId,
								withExpenses
							)}
					/>
				{/if}
			{/key}
		</SectionCard>

		<MembersSection
			group={{ id: group.id, members: group.members, owner: group.owner }}
			{participants}
			{userId}
			onChanged={() => store.refresh()}
		/>

		<InviteLink
			groupId={group.id}
			groupName={group.name}
			inviteKey={group.invite_key}
			isOwner={group.owner === userId}
			onRegenerated={() => store.refresh()}
		/>

		<SectionCard
			title={t.leave.title}
			description={isOwner ? t.leave.ownerDescription : t.leave.description}
		>
			<OnlineOnly reason={t.leave.offline}>
				{#snippet children({ disabled })}
					<Button
						variant="outline"
						disabled={disabled || isOwner}
						onclick={() => (leaveOpen = true)}
					>
						{t.leave.button}
					</Button>
				{/snippet}
			</OnlineOnly>
		</SectionCard>
	</div>

	<ConfirmDialog
		bind:open={leaveOpen}
		title={t.leave.confirmTitle(group.name)}
		description={t.leave.description}
		confirmLabel={t.leave.confirm}
		onConfirm={leave}
	/>
{/if}
