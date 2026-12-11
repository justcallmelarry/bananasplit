<script lang="ts">
	import InlineError from '#lib/components/app/inline-error.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import * as RadioGroup from '#lib/components/ui/radio-group/index.js';

	/**
	 * Resuming a paused series that missed occurrences asks what to do about them. Skipping is the
	 * default: nothing is made for the time it was paused.
	 */
	let {
		open = $bindable(false),
		title,
		onConfirm
	}: {
		open?: boolean;
		title: string;
		onConfirm: (skipMissed: boolean) => Promise<unknown>;
	} = $props();

	const t = {
		heading: (name: string) => `Resume ${name}?`,
		description: 'Some occurrences came due while it was paused. What should happen to them?',
		skip: 'Skip them',
		skipHint: 'The next expense is the first one on or after today. This is the usual choice.',
		catchUp: 'Add them now',
		catchUpHint: 'One expense for each missed period is added, with its original date.',
		cancel: 'Cancel',
		confirm: 'Resume'
	};

	let choice = $state('skip');
	let busy = $state(false);
	let error = $state<string | null>(null);

	$effect(() => {
		if (open) {
			choice = 'skip';
			error = null;
		}
	});

	async function confirm() {
		busy = true;
		error = null;
		try {
			await onConfirm(choice === 'skip');
			open = false;
		} catch (e) {
			error = e instanceof Error ? e.message : 'Something went wrong';
		} finally {
			busy = false;
		}
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content>
		<Dialog.Header>
			<Dialog.Title>{t.heading(title)}</Dialog.Title>
			<Dialog.Description>{t.description}</Dialog.Description>
		</Dialog.Header>
		<RadioGroup.Root bind:value={choice} class="gap-4">
			<div class="flex items-start gap-3">
				<RadioGroup.Item value="skip" id="resume-skip" class="mt-0.5" />
				<Label for="resume-skip" class="flex-col items-start gap-0.5">
					<span>{t.skip}</span>
					<span class="text-sm font-normal text-muted-foreground">{t.skipHint}</span>
				</Label>
			</div>
			<div class="flex items-start gap-3">
				<RadioGroup.Item value="catchUp" id="resume-catch-up" class="mt-0.5" />
				<Label for="resume-catch-up" class="flex-col items-start gap-0.5">
					<span>{t.catchUp}</span>
					<span class="text-sm font-normal text-muted-foreground">{t.catchUpHint}</span>
				</Label>
			</div>
		</RadioGroup.Root>
		{#if error}<InlineError message={error} />{/if}
		<Dialog.Footer>
			<Button variant="outline" disabled={busy} onclick={() => (open = false)}>{t.cancel}</Button>
			<Button disabled={busy} onclick={confirm}>{t.confirm}</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
