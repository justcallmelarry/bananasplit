<script lang="ts">
	import { m } from '#lib/i18n/index.svelte.js';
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
	import ApiAccess from '#lib/components/groups/api-access.svelte';
	import CategoryHelpers from '#lib/components/groups/category-helpers.svelte';
	import CategoriesSection from '#lib/components/groups/categories-section.svelte';
	import DebtsSetting from '#lib/components/groups/debts-setting.svelte';
	import ExportMenu from '#lib/components/expenses/export-menu.svelte';
	import ArchiveGroupRow from '#lib/components/groups/archive-group-row.svelte';
	import DangerZoneRow from '#lib/components/groups/danger-zone-row.svelte';
	import DeleteGroupRow from '#lib/components/groups/delete-group-row.svelte';
	import InviteLink from '#lib/components/groups/invite-link.svelte';
	import MembersSection from '#lib/components/groups/members-section.svelte';
	import GroupNotifications from '#lib/components/groups/group-notifications.svelte';
	import ParticipantsSection from '#lib/components/groups/participants-section.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { config } from '#lib/config.svelte.js';
	import { connectivity } from '#lib/connectivity/connectivity.svelte.js';
	import { hasUnsettled } from '#lib/groups/archive.js';
	import { memberErrorMessage } from '#lib/groups/members.js';
	import { repo } from '#lib/repo/index.js';
	import { getGroupContext } from '#lib/groups/group-context.svelte.js';
	import { participantsWithExpenses } from '#lib/groups/group-settings.js';
	import { isNetworkError, isRateLimited, pbFieldCodes } from '#lib/pb-errors.js';

	const context = getGroupContext();
	const store = $derived(context.store);
	const group = $derived(context.group);
	const participants = $derived(context.participants);
	const withExpenses = $derived(participantsWithExpenses(store.allExpenses));
	const userId = $derived(auth.user?.id ?? '');
	const hasExpenses = $derived(store.allExpenses.length > 0);

	const isOwner = $derived(group?.owner === userId);
	const unsettled = $derived(
		hasUnsettled(Object.values(store.balances).map((balance) => balance.total))
	);
	let leaveOpen = $state(false);

	async function leave() {
		if (!group) return;
		try {
			await leaveGroup(group.id);
		} catch (err) {
			throw new Error(memberErrorMessage(err, m('SettingsPage.leave.failed')));
		}
		// Navigate first: refreshing the overview removes the group the layout is showing.
		await goto('/groups');
		void repo.groups.refresh();
	}

	function initialValues(): GroupFormInitial | null {
		if (!group) return null;
		return {
			name: group.name,
			information: group.information,
			currency: group.currency,
			currencyCode: group.currency_code
		};
	}

	const submit: GroupFormSubmit = async (values) => {
		if (!group) return;
		try {
			await updateGroup(group.id, values);
		} catch (err) {
			const codes = pbFieldCodes(err);
			if (Object.keys(codes).length) return codes;
			if (isNetworkError(err)) toast.error(m('SettingsPage.network'));
			else if (isRateLimited(err)) toast.error(m('SettingsPage.rateLimited'));
			else toast.error(m('SettingsPage.failed'));
			return;
		}
		await store.refresh();
		toast.success(m('SettingsPage.saved'));
	};
</script>

<svelte:head><title>{m('PageTitle.settings')}</title></svelte:head>

{#if group}
	{@const initial = initialValues()}
	<div class="flex flex-col gap-6">
		{#if context.readOnly}
			<SectionCard title={m('SettingsPage.formTitle')}>
				<p class="text-sm text-muted-foreground" data-testid="settings-locked">
					{m('GroupDeletion.settingsLocked')}
				</p>
			</SectionCard>
		{:else}
			<SectionCard title={m('SettingsPage.formTitle')}>
				{#if initial}
					<GroupForm
						{initial}
						withParticipants={false}
						submitLabel={m('Expenses.ActiveUserModal.save')}
						onsubmit={submit}
						currencyWarning={hasExpenses ? m('SettingsPage.currencyWarning') : undefined}
					/>
				{/if}
				<DebtsSetting
					groupId={group.id}
					pairwise={group.pairwise_debts ?? false}
					onSaved={() => store.refresh()}
				/>
			</SectionCard>

			<ParticipantsSection
				groupId={group.id}
				{participants}
				{userId}
				{withExpenses}
				onChanged={() => store.refresh()}
			/>

			<CategoriesSection
				groupId={group.id}
				categories={repo.groups.categories}
				hidden={group.hidden_categories ?? []}
				onSaved={() => store.refresh()}
			>
				<CategoryHelpers
					groupId={group.id}
					suggestionsOff={store.prefs?.category_suggestions_off ?? false}
					frequentOff={store.prefs?.frequent_categories_off ?? false}
				/>
			</CategoriesSection>
		{/if}

		<SectionCard
			title={m('SettingsPage.export.title')}
			description={m('SettingsPage.export.description')}
		>
			<ExportMenu
				data={{
					group,
					participants: store.participants,
					categories: repo.groups.categories,
					expenses: store.expenses,
					series: store.series,
					activities: store.activities
				}}
				loadActivities={() => store.loadAllActivities()}
			/>
		</SectionCard>

		<MembersSection
			group={{ id: group.id, members: group.members, owner: group.owner }}
			{participants}
			activities={store.activities}
			{userId}
			onChanged={() => store.refresh()}
		/>

		{#if config.current.pushPublicKey}
			<GroupNotifications groupId={group.id} prefs={store.prefs ?? null} />
		{/if}

		{#if !context.readOnly}
			<InviteLink
				groupId={group.id}
				groupName={group.name}
				inviteKey={group.invite_key}
				isOwner={group.owner === userId}
				onRegenerated={() => store.refresh()}
			/>
		{/if}

		{#if !context.readOnly}
			<ApiAccess
				groupId={group.id}
				currency={group.currency}
				currencyCode={group.currency_code}
				participantNames={participants.map((p) => p.name)}
			/>
		{/if}

		<SectionCard title={m('SettingsPage.danger.title')} class="border-destructive/40">
			<div class="divide-y" data-testid="danger-zone">
				<DangerZoneRow
					title={m('SettingsPage.leave.title')}
					note={isOwner ? m('SettingsPage.leave.ownerNote') : undefined}
				>
					<OnlineOnly reason={m('SettingsPage.leave.offline')}>
						{#snippet children({ disabled })}
							<Button
								variant="outline"
								disabled={disabled || isOwner}
								onclick={() => (leaveOpen = true)}
							>
								{m('SettingsPage.leave.button')}
							</Button>
						{/snippet}
					</OnlineOnly>
				</DangerZoneRow>

				{#if isOwner && !context.readOnly}
					<ArchiveGroupRow
						groupId={group.id}
						groupName={group.name}
						archived={context.archived}
						{unsettled}
						onDone={() => store.refresh()}
					/>
				{/if}

				{#if isOwner && config.current.enableGroupDeletion && !context.readOnly}
					<DeleteGroupRow groupId={group.id} groupName={group.name} />
				{/if}
			</div>
			{#if !connectivity.online}
				<p class="mt-3 text-sm text-muted-foreground" data-testid="online-only-note">
					{m('OnlineOnly.note', { reason: m('SettingsPage.danger.offline') })}
				</p>
			{/if}
		</SectionCard>
	</div>

	<ConfirmDialog
		bind:open={leaveOpen}
		title={m('SettingsPage.leave.confirmTitle', { name: group.name })}
		description={m('SettingsPage.leave.description')}
		confirmLabel={m('SettingsPage.leave.confirm')}
		onConfirm={leave}
	/>
{/if}
