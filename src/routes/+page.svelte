<script lang="ts">
	import { Banana } from '@lucide/svelte';
	import { pb } from '#lib/pocketbase.js';

	const health = pb.health.check();
</script>

<main class="flex min-h-screen flex-col items-center justify-center gap-4">
	<Banana class="size-16 text-yellow-500" />
	<h1 class="text-4xl font-bold tracking-tight">bananasplit</h1>
	{#await health}
		<p class="text-muted-foreground">Checking backend…</p>
	{:then res}
		<p class="text-muted-foreground">Backend: {res.message}</p>
	{:catch}
		<p class="text-destructive">Backend unreachable</p>
	{/await}
</main>
