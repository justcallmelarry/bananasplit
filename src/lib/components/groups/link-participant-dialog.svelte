<script lang="ts">
	import { m } from '#lib/i18n/index.svelte.js';
	import InlineError from '#lib/components/app/inline-error.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import * as RadioGroup from '#lib/components/ui/radio-group/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';

	/** Picks which guest a member is linked to. `onConfirm` may throw an Error to show its message. */
	let {
		open = $bindable(false),
		memberName,
		isYou,
		guests,
		onConfirm
	}: {
		open?: boolean;
		memberName: string | null;
		isYou: boolean;
		guests: readonly { id: string; name: string }[];
		onConfirm: (participantId: string) => Promise<unknown>;
	} = $props();

	let choice = $state('');
	let busy = $state(false);
	let error = $state<string | null>(null);

	$effect(() => {
		if (open) {
			choice = '';
			error = null;
		}
	});

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		if (!choice) {
			error = m('LinkParticipantDialog.choose');
			return;
		}
		busy = true;
		error = null;
		try {
			await onConfirm(choice);
			open = false;
		} catch (err) {
			error = err instanceof Error ? err.message : m('LinkParticipantDialog.failed');
		} finally {
			busy = false;
		}
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content>
		<form class="flex flex-col gap-4" novalidate onsubmit={submit}>
			<Dialog.Header>
				<Dialog.Title>
					{isYou ? m('LinkParticipantDialog.titleYou') : m('LinkParticipantDialog.title')}
				</Dialog.Title>
				<Dialog.Description>
					{memberName && !isYou ? `${memberName}: ` : ''}{isYou
						? m('LinkParticipantDialog.descriptionYou')
						: m('LinkParticipantDialog.description')}
				</Dialog.Description>
			</Dialog.Header>
			<fieldset>
				<legend class="sr-only">
					{isYou ? m('LinkParticipantDialog.titleYou') : m('LinkParticipantDialog.title')}
				</legend>
				<RadioGroup.Root bind:value={choice} class="gap-2">
					{#each guests as guest (guest.id)}
						<Label
							class="flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-3 font-normal has-data-checked:border-primary has-data-checked:bg-accent"
						>
							<RadioGroup.Item value={guest.id} />
							{guest.name}
						</Label>
					{/each}
				</RadioGroup.Root>
			</fieldset>
			{#if error}<InlineError message={error} />{/if}
			<Dialog.Footer>
				<Button type="button" variant="outline" disabled={busy} onclick={() => (open = false)}>
					{m('GroupForm.Settings.cancel')}
				</Button>
				<Button type="submit" disabled={busy}>
					{#if busy}<Spinner />{/if}
					{m('LinkParticipantDialog.submit')}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
