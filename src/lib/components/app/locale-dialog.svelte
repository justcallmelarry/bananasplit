<script lang="ts">
	import { m } from '#lib/i18n/index.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import LocaleSwitcher from './locale-switcher.svelte';

	/** The interface language from the user menu; the choice applies as soon as it is made. */
	let { open = $bindable(false) }: { open?: boolean } = $props();
</script>

<Dialog.Root bind:open>
	<Dialog.Content>
		<Dialog.Header>
			<Dialog.Title>{m('LocaleDialog.title')}</Dialog.Title>
			<Dialog.Description>{m('LocaleDialog.description')}</Dialog.Description>
		</Dialog.Header>
		<LocaleSwitcher id="locale-menu" />
		<Dialog.Footer>
			<Button onclick={() => (open = false)} data-testid="locale-dialog-done">
				{m('LocaleDialog.done')}
			</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
