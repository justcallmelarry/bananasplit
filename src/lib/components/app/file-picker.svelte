<script lang="ts">
	import { FileCheck, FileUp } from '@lucide/svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { formatFileSize } from '#lib/format.js';
	import { formatPrefs } from '#lib/format-prefs.svelte.js';
	import { m } from '#lib/i18n/index.svelte.js';
	import { cn } from '#lib/utils.js';

	/**
	 * Picks one file by button or by dropping it on the area. The file input stays in the page,
	 * hidden, so tests and form posts can still use it; `label` names the area for assistive
	 * technology and `onpick` gets the file, or null when the choice was cleared.
	 */
	let {
		id,
		label,
		accept,
		testid,
		onpick
	}: {
		id: string;
		label: string;
		accept?: string;
		testid?: string;
		onpick: (file: File | null) => void;
	} = $props();

	let input = $state<HTMLInputElement | null>(null);
	let file = $state<File | null>(null);
	let dragging = $state(false);

	function take(next: File | null) {
		file = next;
		onpick(next);
	}

	function dropped(event: DragEvent) {
		event.preventDefault();
		dragging = false;
		const first = event.dataTransfer?.files?.[0];
		if (first) take(first);
	}
</script>

<div
	role="group"
	aria-label={label}
	data-testid="file-picker"
	data-dragging={dragging}
	class={cn(
		'flex flex-col items-center gap-3 rounded-xl border-2 border-dashed bg-muted/30 px-4 py-6 text-center transition-colors',
		file && 'border-solid bg-card',
		dragging && 'border-primary bg-primary/5'
	)}
	ondragover={(event) => {
		event.preventDefault();
		dragging = true;
	}}
	ondragleave={() => (dragging = false)}
	ondrop={dropped}
>
	{#if file}
		<FileCheck class="size-8 text-positive" aria-hidden="true" />
		<div class="max-w-full min-w-0">
			<p class="truncate font-medium" data-testid="file-picker-name">{file.name}</p>
			<p class="text-sm text-muted-foreground">
				{formatFileSize(file.size, formatPrefs.formatLocale ?? 'en')}
			</p>
		</div>
		<Button variant="outline" onclick={() => input?.click()}>{m('FilePicker.change')}</Button>
	{:else}
		<FileUp class="size-8 text-muted-foreground" aria-hidden="true" />
		<p class="text-sm text-muted-foreground pointer-coarse:hidden">{m('FilePicker.drop')}</p>
		<Button onclick={() => input?.click()}>{m('FilePicker.choose')}</Button>
	{/if}
	<input
		{id}
		bind:this={input}
		type="file"
		class="hidden"
		{accept}
		data-testid={testid}
		onchange={(event) => take(event.currentTarget.files?.[0] ?? null)}
	/>
</div>
