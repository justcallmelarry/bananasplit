<script lang="ts">
	import { SearchX } from '@lucide/svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import EmptyState from './empty-state.svelte';
</script>

<EmptyState title="Page not found" description="This page doesn't exist." icon={SearchX}>
	<Button href="/">Go home</Button>
</EmptyState>
