<script lang="ts">
	import { m } from '#lib/i18n/index.svelte.js';
	import { onMount } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { pwa } from '#lib/pwa/pwa.svelte.js';

	onMount(() => pwa.start());

	$effect(() => {
		if (!pwa.updateReady) return;
		toast(m('PwaHost.updateAvailable'), {
			id: 'pwa-update',
			duration: Number.POSITIVE_INFINITY,
			action: { label: m('PwaHost.reload'), onClick: () => pwa.applyUpdate() }
		});
	});
</script>

<Dialog.Root bind:open={pwa.iosHintOpen}>
	<Dialog.Content>
		<Dialog.Header>
			<Dialog.Title>{m('PwaHost.title')}</Dialog.Title>
			<Dialog.Description>{m('PwaHost.description')}</Dialog.Description>
		</Dialog.Header>
		<ol class="list-decimal space-y-2 ps-5 text-sm">
			<li>{m('PwaHost.step1')}</li>
			<li>{m('PwaHost.step2')}</li>
			<li>{m('PwaHost.step3')}</li>
		</ol>
		<Dialog.Footer>
			<Button onclick={() => (pwa.iosHintOpen = false)}>{m('PwaHost.gotIt')}</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
