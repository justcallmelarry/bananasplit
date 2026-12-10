<script lang="ts">
	import { toast } from 'svelte-sonner';
	import { joinGroup } from '#lib/api/invites.js';
	import { auth } from '#lib/auth.svelte.js';
	import InlineError from '#lib/components/app/inline-error.svelte';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import * as RadioGroup from '#lib/components/ui/radio-group/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import { fieldErrors, type FieldErrors } from '#lib/form-errors.js';
	import { errorStatus, isNetworkError, isRateLimited, pbFieldCodes } from '#lib/pb-errors.js';
	import { joinGroupSchema } from '#lib/schemas.js';

	/**
	 * Blocks the group when a member has no participant linked to them, which should not happen:
	 * accounts replaced Spliit's "Who are you?". The member picks one or adds a new one through the
	 * invite route, which links it without changing the member list.
	 */
	let {
		groupName,
		inviteKey,
		candidates,
		canAdd,
		onLinked
	}: {
		groupName: string;
		inviteKey: string;
		candidates: { id: string; name: string }[];
		canAdd: boolean;
		onLinked: () => Promise<unknown> | unknown;
	} = $props();

	const t = {
		title: 'Who are you in this group?',
		description: (group: string) =>
			`Your account is in ${group} but isn't linked to a person there. Choose who you are to continue.`,
		newOption: "I'm not on the list",
		newName: 'Your name in this group',
		submit: 'Continue',
		taken: 'Someone else just took that person. Pick again.',
		network: 'This needs a connection. Check it and try again.',
		rateLimited: 'Too many attempts. Wait a minute and try again.',
		failed: "Couldn't link you to the group. Try again.",
		errors: {
			min2: 'Use at least 2 characters.',
			max50: 'Use at most 50 characters.',
			duplicateParticipantName: 'Someone in the group already has this name.',
			groupFull: 'The group is full: it can have at most 100 participants.',
			chooseParticipant: 'Choose who you are.',
			invalid: 'Check this field.'
		} as Record<string, string>
	};

	const NEW = 'new';
	let choice = $state('');
	let newName = $state(auth.user?.name ?? '');
	let errors = $state<FieldErrors>({});
	let busy = $state(false);

	const message = (path: string) =>
		errors[path] ? (t.errors[errors[path]] ?? t.errors.invalid) : undefined;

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
		busy = true;
		try {
			await joinGroup(inviteKey, parsed.data);
			await onLinked();
		} catch (err) {
			const codes = pbFieldCodes(err);
			if (Object.keys(codes).length) errors = codes;
			else if (errorStatus(err) === 409) {
				toast.error(t.taken);
				choice = '';
				await onLinked();
			} else if (isNetworkError(err)) toast.error(t.network);
			else if (isRateLimited(err)) toast.error(t.rateLimited);
			else toast.error(t.failed);
		} finally {
			busy = false;
		}
	}
</script>

<AlertDialog.Root open>
	<AlertDialog.Content onEscapeKeydown={(event) => event.preventDefault()}>
		<form class="flex flex-col gap-4" novalidate onsubmit={submit}>
			<AlertDialog.Header>
				<AlertDialog.Title>{t.title}</AlertDialog.Title>
				<AlertDialog.Description>{t.description(groupName)}</AlertDialog.Description>
			</AlertDialog.Header>

			<fieldset class="flex flex-col gap-3">
				<legend class="sr-only">{t.title}</legend>
				<RadioGroup.Root bind:value={choice} class="gap-2">
					{#each candidates as participant (participant.id)}
						<Label
							class="flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-3 font-normal has-data-checked:border-primary has-data-checked:bg-accent"
						>
							<RadioGroup.Item value={participant.id} />
							{participant.name}
						</Label>
					{/each}
					{#if canAdd}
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
						<Label for="active-new-name">{t.newName}</Label>
						<Input
							id="active-new-name"
							bind:value={newName}
							autocomplete="name"
							aria-invalid={!!message('newParticipantName')}
							oninput={() => delete errors.newParticipantName}
						/>
						{#if message('newParticipantName')}
							<p class="text-sm text-destructive">{message('newParticipantName')}</p>
						{/if}
					</div>
				{/if}
				{#if message('') ?? message('participantId')}
					<InlineError message={message('') ?? message('participantId') ?? ''} />
				{/if}
			</fieldset>

			<AlertDialog.Footer>
				<Button type="submit" disabled={busy}>
					{#if busy}<Spinner />{/if}
					{t.submit}
				</Button>
			</AlertDialog.Footer>
		</form>
	</AlertDialog.Content>
</AlertDialog.Root>
