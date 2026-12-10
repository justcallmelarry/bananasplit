<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { CircleX, UsersRound, WifiOff } from '@lucide/svelte';
	import { onMount } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { joinGroup, previewInvite, type InvitePreview } from '#lib/api/invites.js';
	import { auth } from '#lib/auth.svelte.js';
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

	const t = {
		title: (group: string) => `Join ${group}`,
		description: 'Your friends added some people already. Are you one of them?',
		descriptionNoGuests: 'Choose the name the group will see.',
		existing: 'I am one of these people',
		newOption: "I'm not on the list",
		newName: 'Your name in this group',
		submit: 'Join group',
		memberTitle: (group: string) => `You're already in ${group}`,
		openGroup: 'Open the group',
		invalidTitle: "This invite link doesn't work",
		invalid: 'It may be mistyped, or the group created a new link. Ask for a fresh one.',
		deletingTitle: 'This group is being deleted',
		deleting: 'It can no longer be joined. Ask the group about it.',
		fullTitle: 'This group is full',
		full: 'Every name is taken and a group can have at most 100 participants.',
		networkTitle: "Couldn't reach the server",
		network: 'Joining a group needs a connection. Check it and try again.',
		retry: 'Try again',
		taken: 'Someone else just joined as that person. Pick again.',
		rateLimited: 'Too many attempts. Wait a minute and try again.',
		failed: "Couldn't join the group. Try again.",
		errors: {
			min2: 'Use at least 2 characters.',
			max50: 'Use at most 50 characters.',
			duplicateParticipantName: 'Someone in the group already has this name.',
			groupFull: 'The group is full: it can have at most 100 participants.',
			chooseParticipant: 'Choose who you are.',
			invalid: 'Check this field.'
		} as Record<string, string>
	};

	const code = $derived(page.params.inviteCode ?? '');

	type State =
		| { kind: 'loading' }
		| { kind: 'ready'; preview: InvitePreview }
		| { kind: 'invalid' | 'deleting' | 'network' };
	let view = $state<State>({ kind: 'loading' });

	const NEW = 'new';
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
				const stillThere = preview.unclaimedParticipants.some((p) => p.id === choice);
				if (!stillThere || choice === '') {
					choice = match?.id ?? (preview.unclaimedParticipants.length ? '' : NEW);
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
		return key ? (t.errors[key] ?? t.errors.invalid) : undefined;
	}

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const parsed = joinGroupSchema.safeParse(
			choice === NEW ? { newParticipantName: newName } : choice ? { participantId: choice } : {}
		);
		if (!parsed.success) {
			errors = fieldErrors(parsed.error);
			return;
		}
		errors = {};
		joining = true;
		try {
			const { groupId } = await joinGroup(code, parsed.data);
			await goto(`/groups/${groupId}`, { replace: true });
		} catch (err) {
			const status = errorStatus(err);
			const codes = pbFieldCodes(err);
			if (Object.keys(codes).length) errors = codes;
			else if (status === 409) {
				toast.error(t.taken);
				choice = '';
				await load();
			} else if (status === 404 || status === 410) await load();
			else if (isNetworkError(err)) toast.error(t.network);
			else if (isRateLimited(err)) toast.error(t.rateLimited);
			else toast.error(t.failed);
		} finally {
			joining = false;
		}
	}
</script>

<svelte:head><title>Join a group · bananasplit</title></svelte:head>

{#snippet problem(Icon: typeof CircleX, title: string, text: string, retry = false)}
	<SectionCard>
		<div class="flex flex-col items-center gap-3 py-4 text-center">
			<Icon class="size-10 text-muted-foreground" aria-hidden="true" />
			<h1 class="text-xl font-semibold">{title}</h1>
			<p class="text-muted-foreground">{text}</p>
			{#if retry}<Button onclick={load}>{t.retry}</Button>{/if}
		</div>
	</SectionCard>
{/snippet}

<div class="mx-auto max-w-md">
	{#if view.kind === 'loading'}
		<div class="flex min-h-[40vh] items-center justify-center"><Spinner class="size-6" /></div>
	{:else if view.kind === 'invalid'}
		{@render problem(CircleX, t.invalidTitle, t.invalid)}
	{:else if view.kind === 'deleting'}
		{@render problem(CircleX, t.deletingTitle, t.deleting)}
	{:else if view.kind === 'network'}
		{@render problem(WifiOff, t.networkTitle, t.network, true)}
	{:else if view.kind === 'ready' && view.preview.alreadyMember}
		<SectionCard>
			<div class="flex flex-col items-center gap-4 py-4 text-center">
				<UsersRound class="size-10 text-muted-foreground" aria-hidden="true" />
				<h1 class="text-xl font-semibold">{t.memberTitle(view.preview.groupName)}</h1>
				<Button size="lg" href="/groups/{view.preview.groupId}">{t.openGroup}</Button>
			</div>
		</SectionCard>
	{:else if view.kind === 'ready' && !view.preview.alreadyMember}
		{@const preview = view.preview}
		{#if !preview.unclaimedParticipants.length && !preview.canAddParticipant}
			{@render problem(UsersRound, t.fullTitle, t.full)}
		{:else}
			<SectionCard>
				<form class="flex flex-col gap-5" novalidate onsubmit={submit}>
					<div>
						<h1 class="text-xl font-semibold">{t.title(preview.groupName)}</h1>
						<p class="text-sm text-muted-foreground">
							{preview.unclaimedParticipants.length ? t.description : t.descriptionNoGuests}
						</p>
					</div>

					<fieldset class="flex flex-col gap-3">
						<legend class="sr-only">{t.existing}</legend>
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
									{t.newOption}
								</Label>
							{/if}
						</RadioGroup.Root>
						{#if choice === NEW}
							<div class="flex flex-col gap-2 pl-1">
								<Label for="new-name">{t.newName}</Label>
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

					<OnlineOnly reason="Joining a group needs a connection." note>
						{#snippet children({ disabled })}
							<Button type="submit" size="lg" disabled={joining || disabled}>
								{#if joining}<Spinner />{/if}
								{t.submit}
							</Button>
						{/snippet}
					</OnlineOnly>
				</form>
			</SectionCard>
		{/if}
	{/if}
</div>
