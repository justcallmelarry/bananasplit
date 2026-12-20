<script lang="ts">
	import { m, mTry } from '#lib/i18n/index.svelte.js';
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
	 * Offers a member without a participant to pick one or add a new one, through the invite route,
	 * which links it without changing the member list. A member may stay without one (an account kept
	 * for the API, say), so the dialog can be closed; `onClose` remembers that.
	 */
	let {
		groupName,
		inviteKey,
		candidates,
		canAdd,
		onLinked,
		onClose
	}: {
		groupName: string;
		inviteKey: string;
		candidates: { id: string; name: string }[];
		canAdd: boolean;
		onLinked: () => Promise<unknown> | unknown;
		onClose: () => void;
	} = $props();

	const NEW = 'new';
	let choice = $state('');
	let newName = $state(auth.user?.name ?? '');
	let errors = $state<FieldErrors>({});
	let busy = $state(false);

	const message = (path: string) =>
		errors[path]
			? (mTry(`ChooseParticipantDialog.errors.${errors[path]}`) ??
				m('ChooseParticipantDialog.errors.invalid'))
			: undefined;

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
				toast.error(m('ChooseParticipantDialog.taken'));
				choice = '';
				await onLinked();
			} else if (isNetworkError(err)) toast.error(m('ChooseParticipantDialog.network'));
			else if (isRateLimited(err)) toast.error(m('ChooseParticipantDialog.rateLimited'));
			else toast.error(m('ChooseParticipantDialog.failed'));
		} finally {
			busy = false;
		}
	}
</script>

<AlertDialog.Root
	open
	onOpenChange={(open) => {
		if (!open) onClose();
	}}
>
	<AlertDialog.Content>
		<form class="flex flex-col gap-4" novalidate onsubmit={submit}>
			<AlertDialog.Header>
				<AlertDialog.Title>{m('ChooseParticipantDialog.title')}</AlertDialog.Title>
				<AlertDialog.Description>
					{m('ChooseParticipantDialog.description', { group: groupName })}
				</AlertDialog.Description>
			</AlertDialog.Header>

			<fieldset class="flex flex-col gap-3">
				<legend class="sr-only">{m('ChooseParticipantDialog.title')}</legend>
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
							{m('ChooseParticipantDialog.newOption')}
						</Label>
					{/if}
				</RadioGroup.Root>
				{#if choice === NEW}
					<div class="flex flex-col gap-2 ps-1">
						<Label for="active-new-name">{m('ChooseParticipantDialog.newName')}</Label>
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
				<Button type="button" variant="outline" disabled={busy} onclick={onClose}>
					{m('ChooseParticipantDialog.notNow')}
				</Button>
				<Button type="submit" disabled={busy}>
					{#if busy}<Spinner />{/if}
					{m('CreateFromReceipt.Dialog.continue')}
				</Button>
			</AlertDialog.Footer>
		</form>
	</AlertDialog.Content>
</AlertDialog.Root>
