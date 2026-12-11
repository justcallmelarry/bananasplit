<script lang="ts">
	import { m } from '#lib/i18n/index.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import FormatSettings from './format-settings.svelte';

	/** The regional format settings from the user menu, so they are easy to find. */
	let { open = $bindable(false) }: { open?: boolean } = $props();
</script>

<Dialog.Root bind:open>
	<Dialog.Content>
		<Dialog.Header>
			<Dialog.Title>{m('FormatDialog.title')}</Dialog.Title>
			<Dialog.Description>{m('FormatDialog.description')}</Dialog.Description>
		</Dialog.Header>
		<FormatSettings idPrefix="format-menu" />
		<Dialog.Footer>
			<Button onclick={() => (open = false)}>{m('FormatDialog.done')}</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
