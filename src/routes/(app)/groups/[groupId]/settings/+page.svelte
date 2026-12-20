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
	import DangerZone from '#lib/components/app/danger-zone.svelte';
	import DangerZoneRow from '#lib/components/app/danger-zone-row.svelte';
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
		{/if}

		<div class="flex flex-col gap-3">
			{#if !context.readOnly}
				<SectionCard title={m('SettingsPage.people')} flush>
					<ParticipantsSection
						groupId={group.id}
						{participants}
						{userId}
						{withExpenses}
						onChanged={() => store.refresh()}
					/>
				</SectionCard>
			{/if}
			<SectionCard title={context.readOnly ? m('SettingsPage.people') : undefined} flush>
				<MembersSection
					group={{ id: group.id, members: group.members, owner: group.owner }}
					{participants}
					{userId}
					onChanged={() => store.refresh()}
				/>
			</SectionCard>
		</div>

		{#if !context.readOnly}
			<InviteLink
				groupId={group.id}
				groupName={group.name}
				inviteKey={group.invite_key}
				isOwner={group.owner === userId}
				onRegenerated={() => store.refresh()}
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

		<div class="flex flex-col gap-3">
			<SectionCard title={m('SettingsPage.data')}>
				<section class="flex flex-col gap-4" aria-labelledby="export-heading">
					<div class="flex flex-col gap-1">
						<h3 id="export-heading" class="text-sm font-semibold">
							{m('SettingsPage.export.title')}
						</h3>
						<p class="text-sm text-muted-foreground">{m('SettingsPage.export.description')}</p>
					</div>
					<div>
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
					</div>
				</section>
			</SectionCard>
			{#if !context.readOnly}
				<SectionCard>
					<ApiAccess
						groupId={group.id}
						currency={group.currency}
						currencyCode={group.currency_code}
						participantNames={participants.map((p) => p.name)}
					/>
				</SectionCard>
			{/if}
		</div>

		{#if config.current.pushPublicKey}
			<GroupNotifications groupId={group.id} prefs={store.prefs ?? null} />
		{/if}

		<DangerZone>
			<DangerZoneRow
				title={m('SettingsPage.leave.title')}
				note={isOwner ? m('SettingsPage.leave.ownerNote') : undefined}
			>
				{#snippet children({ titleId })}
					<OnlineOnly reason={m('SettingsPage.leave.offline')}>
						{#snippet children({ disabled })}
							<Button
								variant="outline"
								disabled={disabled || isOwner}
								aria-describedby={titleId}
								onclick={() => (leaveOpen = true)}
							>
								{m('SettingsPage.leave.button')}
							</Button>
						{/snippet}
					</OnlineOnly>
				{/snippet}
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
		</DangerZone>
	</div>

	<ConfirmDialog
		bind:open={leaveOpen}
		title={m('SettingsPage.leave.confirmTitle', { name: group.name })}
		description={m('SettingsPage.leave.description')}
		confirmLabel={m('SettingsPage.leave.confirm')}
		onConfirm={leave}
	/>
{/if}
