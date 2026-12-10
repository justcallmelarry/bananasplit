<script lang="ts">
	import { onMount } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { pwa } from '#lib/pwa/pwa.svelte.js';

	onMount(() => pwa.start());

	$effect(() => {
		if (!pwa.updateReady) return;
		toast('New version available', {
			id: 'pwa-update',
			duration: Number.POSITIVE_INFINITY,
			action: { label: 'Reload', onClick: () => pwa.applyUpdate() }
		});
	});
</script>

<Dialog.Root bind:open={pwa.iosHintOpen}>
	<Dialog.Content>
		<Dialog.Header>
			<Dialog.Title>Add bananasplit to your Home Screen</Dialog.Title>
			<Dialog.Description>
				Installed, it opens like an app, works offline, and your data stays on this device instead
				of being cleared by Safari after a week of not visiting.
			</Dialog.Description>
		</Dialog.Header>
		<ol class="list-decimal space-y-2 pl-5 text-sm">
			<li>Tap the Share button in the browser's toolbar.</li>
			<li>Choose <strong>Add to Home Screen</strong>.</li>
			<li>Tap <strong>Add</strong>, then open bananasplit from your Home Screen.</li>
		</ol>
		<Dialog.Footer>
			<Button onclick={() => (pwa.iosHintOpen = false)}>Got it</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
