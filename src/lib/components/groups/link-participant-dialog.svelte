<script lang="ts">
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

	const t = {
		title: (you: boolean) => (you ? 'Who are you in this group?' : 'Link a participant'),
		description: (you: boolean) =>
			you
				? 'Pick the person you are. Their expenses become yours.'
				: 'Pick the person this account is. Their expenses become the member’s.',
		submit: 'Link',
		cancel: 'Cancel',
		choose: 'Choose a participant.',
		failed: "Couldn't link the participant. Try again."
	};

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
			error = t.choose;
			return;
		}
		busy = true;
		error = null;
		try {
			await onConfirm(choice);
			open = false;
		} catch (err) {
			error = err instanceof Error ? err.message : t.failed;
		} finally {
			busy = false;
		}
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content>
		<form class="flex flex-col gap-4" novalidate onsubmit={submit}>
			<Dialog.Header>
				<Dialog.Title>{t.title(isYou)}</Dialog.Title>
				<Dialog.Description>
					{memberName && !isYou ? `${memberName}: ` : ''}{t.description(isYou)}
				</Dialog.Description>
			</Dialog.Header>
			<fieldset>
				<legend class="sr-only">{t.title(isYou)}</legend>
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
					{t.cancel}
				</Button>
				<Button type="submit" disabled={busy}>
					{#if busy}<Spinner />{/if}
					{t.submit}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
