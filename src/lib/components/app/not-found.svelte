<script lang="ts">
	import { m } from '#lib/i18n/index.svelte.js';
	import { SearchX } from '@lucide/svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import EmptyState from './empty-state.svelte';
</script>

<EmptyState
	title={m('NotFound.title')}
	description={m('NotFound.description')}
	icon={SearchX}
	level={1}
>
	<Button href="/">{m('NotFound.home')}</Button>
</EmptyState>
