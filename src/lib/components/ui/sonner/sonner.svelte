<script lang="ts">
	import { mode } from 'mode-watcher';
	import { Toaster as Sonner, type ToasterProps as SonnerProps } from 'svelte-sonner';
	import Loader2Icon from '@lucide/svelte/icons/loader-2';
	import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
	import OctagonXIcon from '@lucide/svelte/icons/octagon-x';
	import InfoIcon from '@lucide/svelte/icons/info';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';

	let { ...restProps }: SonnerProps = $props();

	// richColors would use sonner's own palette; every type stays on the popover surface and only
	// the text takes the semantic token (each pair is in check:contrast). Raw tokens, because the
	// `--color-*` names exist only inside Tailwind's `@theme inline`, not at runtime.
	const types = {
		normal: 'popover-foreground',
		info: 'popover-foreground',
		success: 'success',
		warning: 'warning',
		error: 'destructive'
	};
	const tokenStyle = Object.entries(types)
		.map(
			([type, text]) =>
				`--${type}-bg: var(--popover); --${type}-border: var(--border); --${type}-text: var(--${text});`
		)
		.join(' ');
</script>

<Sonner
	theme={mode.current}
	class="toaster group"
	style={tokenStyle}
	toastOptions={{
		classes: {
			toast: 'cn-toast'
		}
	}}
	{...restProps}
>
	{#snippet loadingIcon()}
		<Loader2Icon class="size-4 animate-spin" />
	{/snippet}
	{#snippet successIcon()}
		<CircleCheckIcon class="size-4" />
	{/snippet}
	{#snippet errorIcon()}
		<OctagonXIcon class="size-4" />
	{/snippet}
	{#snippet infoIcon()}
		<InfoIcon class="size-4" />
	{/snippet}
	{#snippet warningIcon()}
		<TriangleAlertIcon class="size-4" />
	{/snippet}
</Sonner>
