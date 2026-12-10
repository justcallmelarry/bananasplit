<script lang="ts">
	import { toast } from 'svelte-sonner';
	import { updateGroup } from '#lib/api/groups.js';
	import { auth } from '#lib/auth.svelte.js';
	import SectionCard from '#lib/components/app/section-card.svelte';
	import GroupForm, {
		type GroupFormInitial,
		type GroupFormSubmit
	} from '#lib/components/groups/group-form.svelte';
	import InviteLink from '#lib/components/groups/invite-link.svelte';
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
			'Changing the currency does not convert existing expenses. Their amounts stay as entered and are shown in the new currency.'
	};

	const context = getGroupContext();
	const store = $derived(context.store);
	const group = $derived(context.group);
	const participants = $derived(context.participants);
	const withExpenses = $derived(participantsWithExpenses(store.expenses));
	const userId = $derived(auth.user?.id ?? '');
	const hasExpenses = $derived(store.expenses.length > 0);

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

		<InviteLink
			groupId={group.id}
			groupName={group.name}
			inviteKey={group.invite_key}
			isOwner={group.owner === userId}
			onRegenerated={() => store.refresh()}
		/>
	</div>
{/if}
