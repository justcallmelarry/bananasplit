<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import FormatSettings from './format-settings.svelte';

	/** The regional format settings from the user menu, so they are easy to find. */
	let { open = $bindable(false) }: { open?: boolean } = $props();

	const t = {
		title: 'Regional format',
		description: 'Choose how amounts and dates are written for you.',
		done: 'Done'
	};
</script>

<Dialog.Root bind:open>
	<Dialog.Content>
		<Dialog.Header>
			<Dialog.Title>{t.title}</Dialog.Title>
			<Dialog.Description>{t.description}</Dialog.Description>
		</Dialog.Header>
		<FormatSettings idPrefix="format-menu" />
		<Dialog.Footer>
			<Button onclick={() => (open = false)}>{t.done}</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
