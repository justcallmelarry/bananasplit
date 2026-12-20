<script lang="ts">
	import { m, mTry } from '#lib/i18n/index.svelte.js';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { CircleX, UsersRound, WifiOff } from '@lucide/svelte';
	import { onMount } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { joinGroup, previewInvite, type InvitePreview } from '#lib/api/invites.js';
	import { auth } from '#lib/auth.svelte.js';
	import { closePrompt } from '#lib/groups/participant-prompt.svelte.js';
	import InlineError from '#lib/components/app/inline-error.svelte';
	import SectionCard from '#lib/components/app/section-card.svelte';
	import OnlineOnly from '#lib/components/app/online-only.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import * as RadioGroup from '#lib/components/ui/radio-group/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import { fieldErrors, type FieldErrors } from '#lib/form-errors.js';
	import { errorStatus, isNetworkError, isRateLimited, pbFieldCodes } from '#lib/pb-errors.js';
	import { joinGroupSchema } from '#lib/schemas.js';

	const code = $derived(page.params.inviteCode ?? '');

	type State =
		| { kind: 'loading' }
		| { kind: 'ready'; preview: InvitePreview }
		| { kind: 'invalid' | 'deleting' | 'network' };
	let view = $state<State>({ kind: 'loading' });

	const NEW = 'new';
	const NONE = 'none';
	let choice = $state('');
	let newName = $state(auth.user?.name ?? '');
	let errors = $state<FieldErrors>({});
	let joining = $state(false);

	async function load() {
		view = { kind: 'loading' };
		try {
			const preview = await previewInvite(code);
			view = { kind: 'ready', preview };
			if (!preview.alreadyMember) {
				const own = (auth.user?.name ?? '').trim().toLowerCase();
				const match = preview.unclaimedParticipants.find((p) => p.name.toLowerCase() === own);
				const stillThere =
					choice === NONE || preview.unclaimedParticipants.some((p) => p.id === choice);
				if (!stillThere || choice === '') {
					choice =
						match?.id ??
						(preview.unclaimedParticipants.length ? '' : preview.canAddParticipant ? NEW : NONE);
				}
			}
		} catch (err) {
			const status = errorStatus(err);
			view = {
				kind: status === 410 ? 'deleting' : isNetworkError(err) ? 'network' : 'invalid'
			};
		}
	}

	onMount(load);

	function message(path: string) {
		const key = errors[path];
		return key ? (mTry(`InvitePage.errors.${key}`) ?? m('InvitePage.errors.invalid')) : undefined;
	}

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const parsed = joinGroupSchema.safeParse(
			choice === NEW
				? { newParticipantName: newName }
				: choice === NONE
					? { noParticipant: true }
					: choice
						? { participantId: choice }
						: {}
		);
		if (!parsed.success) {
			errors = fieldErrors(parsed.error);
			return;
		}
		errors = {};
		joining = true;
		try {
			const { groupId } = await joinGroup(code, parsed.data);
			if (choice === NONE && auth.user) closePrompt(auth.user.id, groupId);
			await goto(`/groups/${groupId}`, { replace: true });
		} catch (err) {
			const status = errorStatus(err);
			const codes = pbFieldCodes(err);
			if (Object.keys(codes).length) errors = codes;
			else if (status === 409) {
				toast.error(m('InvitePage.taken'));
				choice = '';
				await load();
			} else if (status === 404 || status === 410) await load();
			else if (isNetworkError(err)) toast.error(m('InvitePage.network'));
			else if (isRateLimited(err)) toast.error(m('InvitePage.rateLimited'));
			else toast.error(m('InvitePage.failed'));
		} finally {
			joining = false;
		}
	}
</script>

<svelte:head><title>{m('PageTitle.joinAGroup')}</title></svelte:head>

{#snippet problem(Icon: typeof CircleX, title: string, text: string, retry = false)}
	<SectionCard>
		<div class="flex flex-col items-center gap-3 py-4 text-center">
			<Icon class="size-10 text-muted-foreground" aria-hidden="true" />
			<h1 class="text-xl font-semibold">{title}</h1>
			<p class="text-muted-foreground">{text}</p>
			{#if retry}<Button onclick={load}>{m('Errors.retry')}</Button>{/if}
		</div>
	</SectionCard>
{/snippet}

<div class="mx-auto max-w-md">
	{#if view.kind === 'loading'}
		<div class="flex min-h-[40vh] items-center justify-center"><Spinner class="size-6" /></div>
	{:else if view.kind === 'invalid'}
		{@render problem(CircleX, m('InvitePage.invalidTitle'), m('InvitePage.invalid'))}
	{:else if view.kind === 'deleting'}
		{@render problem(CircleX, m('InvitePage.deletingTitle'), m('InvitePage.deleting'))}
	{:else if view.kind === 'network'}
		{@render problem(WifiOff, m('InvitePage.networkTitle'), m('InvitePage.network'), true)}
	{:else if view.kind === 'ready' && view.preview.alreadyMember}
		<SectionCard>
			<div class="flex flex-col items-center gap-4 py-4 text-center">
				<UsersRound class="size-10 text-muted-foreground" aria-hidden="true" />
				<h1 class="text-xl font-semibold">
					{m('InvitePage.memberTitle', { group: view.preview.groupName })}
				</h1>
				<Button size="lg" href="/groups/{view.preview.groupId}">{m('InvitePage.openGroup')}</Button>
			</div>
		</SectionCard>
	{:else if view.kind === 'ready' && !view.preview.alreadyMember}
		{@const preview = view.preview}
		<SectionCard>
			<form class="flex flex-col gap-5" novalidate onsubmit={submit}>
				<div>
					<h1 class="text-xl font-semibold">
						{m('InvitePage.title', { group: preview.groupName })}
					</h1>
					<p class="text-sm text-muted-foreground">
						{preview.unclaimedParticipants.length
							? m('InvitePage.description')
							: preview.canAddParticipant
								? m('InvitePage.descriptionNoGuests')
								: m('InvitePage.descriptionFull')}
					</p>
				</div>

				<fieldset class="flex flex-col gap-3">
					<legend class="sr-only">{m('InvitePage.existing')}</legend>
					<RadioGroup.Root bind:value={choice} class="gap-2">
						{#each preview.unclaimedParticipants as participant (participant.id)}
							<Label
								class="flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-3 font-normal has-data-checked:border-primary has-data-checked:bg-accent"
							>
								<RadioGroup.Item value={participant.id} />
								{participant.name}
							</Label>
						{/each}
						{#if preview.canAddParticipant}
							<Label
								class="flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-3 font-normal has-data-checked:border-primary has-data-checked:bg-accent"
							>
								<RadioGroup.Item value={NEW} />
								{m('InvitePage.newOption')}
							</Label>
						{/if}
						<Label
							class="flex cursor-pointer items-start gap-3 rounded-lg border px-3 py-3 font-normal has-data-checked:border-primary has-data-checked:bg-accent"
						>
							<RadioGroup.Item value={NONE} class="mt-0.5" />
							<span class="flex flex-col gap-0.5">
								{m('InvitePage.noParticipantOption')}
								<span class="text-sm text-muted-foreground">
									{m('InvitePage.noParticipantHint')}
								</span>
							</span>
						</Label>
					</RadioGroup.Root>
					{#if choice === NEW}
						<div class="flex flex-col gap-2 ps-1">
							<Label for="new-name">{m('InvitePage.newName')}</Label>
							<Input
								id="new-name"
								bind:value={newName}
								autocomplete="name"
								aria-invalid={!!message('newParticipantName')}
								aria-describedby={message('newParticipantName') ? 'new-name-error' : undefined}
								oninput={() => delete errors.newParticipantName}
							/>
							{#if message('newParticipantName')}
								<p id="new-name-error" class="text-sm text-destructive">
									{message('newParticipantName')}
								</p>
							{/if}
						</div>
					{/if}
					{#if message('') ?? message('participantId')}
						<InlineError message={message('') ?? message('participantId') ?? ''} />
					{/if}
				</fieldset>

				<OnlineOnly reason={m('InvitePage.offline')} note>
					{#snippet children({ disabled })}
						<Button type="submit" size="lg" disabled={joining || disabled}>
							{#if joining}<Spinner />{/if}
							{m('InvitePage.submit')}
						</Button>
					{/snippet}
				</OnlineOnly>
			</form>
		</SectionCard>
	{/if}
</div>
