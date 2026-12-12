<script lang="ts">
	import type { Snippet } from 'svelte';
	import { m } from '#lib/i18n/index.svelte.js';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import { buttonVariants } from '#lib/components/ui/button/index.js';
	import InlineError from './inline-error.svelte';

	/**
	 * Confirmation for destructive actions. `onConfirm` may be async: the dialog stays open and
	 * disabled while it runs, and shows its error message if it throws.
	 */
	let {
		open = $bindable(false),
		title,
		description,
		confirmLabel,
		cancelLabel,
		variant = 'destructive',
		onConfirm,
		children
	}: {
		open?: boolean;
		title: string;
		description: string;
		confirmLabel?: string;
		cancelLabel?: string;
		/** `default` for a confirmation that does not destroy anything. */
		variant?: 'destructive' | 'default';
		onConfirm: () => unknown | Promise<unknown>;
		/** Extra inputs between the text and the buttons. */
		children?: Snippet;
	} = $props();

	let busy = $state(false);
	let error = $state<string | null>(null);

	async function confirm(event: Event) {
		event.preventDefault();
		busy = true;
		error = null;
		try {
			await onConfirm();
			open = false;
		} catch (e) {
			error = e instanceof Error ? e.message : m('Common.somethingWrong');
		} finally {
			busy = false;
		}
	}
</script>

<AlertDialog.Root bind:open>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>{title}</AlertDialog.Title>
			<AlertDialog.Description>{description}</AlertDialog.Description>
		</AlertDialog.Header>
		{@render children?.()}
		{#if error}<InlineError message={error} />{/if}
		<AlertDialog.Footer>
			<AlertDialog.Cancel disabled={busy}>{cancelLabel ?? m('Common.cancel')}</AlertDialog.Cancel>
			<AlertDialog.Action class={buttonVariants({ variant })} disabled={busy} onclick={confirm}>
				{confirmLabel ?? m('Common.delete')}
			</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
