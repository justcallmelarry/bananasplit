<script lang="ts">
	import { m } from '#lib/i18n/index.svelte.js';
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
			error = e instanceof Error ? e.message : m('Common.somethingWrong');
		} finally {
			busy = false;
		}
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content>
		<Dialog.Header>
			<Dialog.Title>{m('ResumeSeriesDialog.heading', { name: title })}</Dialog.Title>
			<Dialog.Description>{m('ResumeSeriesDialog.description')}</Dialog.Description>
		</Dialog.Header>
		<RadioGroup.Root bind:value={choice} class="gap-4">
			<div class="flex items-start gap-3">
				<RadioGroup.Item value="skip" id="resume-skip" class="mt-0.5" />
				<Label for="resume-skip" class="flex-col items-start gap-0.5">
					<span>{m('ResumeSeriesDialog.skip')}</span>
					<span class="text-sm font-normal text-muted-foreground">
						{m('ResumeSeriesDialog.skipHint')}
					</span>
				</Label>
			</div>
			<div class="flex items-start gap-3">
				<RadioGroup.Item value="catchUp" id="resume-catch-up" class="mt-0.5" />
				<Label for="resume-catch-up" class="flex-col items-start gap-0.5">
					<span>{m('ResumeSeriesDialog.catchUp')}</span>
					<span class="text-sm font-normal text-muted-foreground">
						{m('ResumeSeriesDialog.catchUpHint')}
					</span>
				</Label>
			</div>
		</RadioGroup.Root>
		{#if error}<InlineError message={error} />{/if}
		<Dialog.Footer>
			<Button variant="outline" disabled={busy} onclick={() => (open = false)}>
				{m('GroupForm.Settings.cancel')}
			</Button>
			<Button disabled={busy} onclick={confirm}>{m('ResumeSeriesDialog.confirm')}</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
