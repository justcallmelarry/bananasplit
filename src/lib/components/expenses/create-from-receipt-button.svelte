<script lang="ts">
	import { m } from '#lib/i18n/index.svelte.js';
	import { goto } from '$app/navigation';
	import { ReceiptText } from '@lucide/svelte';
	import { toast } from 'svelte-sonner';
	import { deleteDocument, uploadDocument } from '#lib/api/documents.js';
	import { ReceiptError, readReceipt } from '#lib/api/receipt.js';
	import OnlineOnly from '#lib/components/app/online-only.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import { config } from '#lib/config.svelte.js';
	import { DocumentError, prepareImage } from '#lib/documents/prepare.js';
	import { receiptQuery } from '#lib/documents/receipt.js';

	/**
	 * "Create from receipt" (bananasplit#43): the picture is scaled and stored as an unattached
	 * document, the server reads it, and the create form opens filled in with the picture attached.
	 * Shown only when the deployment offers it, and only works with a connection.
	 */
	let { groupId }: { groupId: string } = $props();

	let picker = $state<HTMLInputElement | null>(null);
	let busy = $state(false);

	function problemText(err: unknown, name: string): string {
		if (err instanceof ReceiptError) return m(`Receipt.errors.${err.problem}`);
		if (err instanceof DocumentError) return m(`ExpenseDocuments.errors.${err.problem}`, { name });
		return m('Receipt.errors.failed');
	}

	async function read(file: File) {
		busy = true;
		let uploaded: string | null = null;
		try {
			const image = await prepareImage(file);
			uploaded = (await uploadDocument(groupId, image)).id;
			const receipt = await readReceipt(uploaded);
			const query = receiptQuery({ ...receipt, documentId: uploaded });
			uploaded = null;
			await goto(`/groups/${groupId}/expenses/create?${query}`);
		} catch (err) {
			toast.error(problemText(err, file.name));
			if (uploaded) void deleteDocument(uploaded).catch(() => {});
		} finally {
			busy = false;
		}
	}

	function picked(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		input.value = '';
		if (file) void read(file);
	}
</script>

{#if config.current.enableReceiptExtract && config.current.enableExpenseDocuments}
	<OnlineOnly reason={m('Receipt.offline')}>
		{#snippet children({ disabled })}
			<Button
				variant="outline"
				size="sm"
				disabled={disabled || busy}
				data-testid="create-from-receipt"
				onclick={() => picker?.click()}
			>
				{#if busy}<Spinner />{:else}<ReceiptText />{/if}
				{busy ? m('Receipt.reading') : m('Receipt.button')}
			</Button>
		{/snippet}
	</OnlineOnly>
	<input
		bind:this={picker}
		type="file"
		accept="image/*"
		class="sr-only"
		tabindex="-1"
		aria-hidden="true"
		data-testid="receipt-input"
		onchange={picked}
	/>
{/if}
