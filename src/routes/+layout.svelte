<script lang="ts">
	import '../app.css';
	import { ModeWatcher } from 'mode-watcher';
	import favicon from '#lib/assets/favicon.svg';
	import { Toaster } from '#lib/components/ui/sonner/index.js';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
	<title>bananasplit</title>
</svelte:head>

<ModeWatcher />
<Toaster richColors />

<div class="min-h-dvh bg-background text-foreground">
	{@render children()}
</div>
