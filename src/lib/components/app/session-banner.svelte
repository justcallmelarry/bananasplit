<script lang="ts">
	import { CircleAlert } from '@lucide/svelte';
	import { auth } from '#lib/auth.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';

	const t = {
		message: 'Sign in again to sync your changes.',
		detail: 'You can keep working. Changes stay on this device until you do.',
		action: 'Sign in'
	};
</script>

{#if auth.needsReauth}
	<div role="status" class="border-b bg-muted" data-testid="session-banner">
		<div class="mx-auto flex max-w-4xl items-center gap-3 px-4 py-2 text-sm">
			<CircleAlert class="size-4 shrink-0 text-warning" aria-hidden="true" />
			<p class="min-w-0 flex-1">
				<span class="font-medium">{t.message}</span>
				<span class="hidden text-muted-foreground sm:inline">{t.detail}</span>
			</p>
			<Button size="sm" onclick={() => (auth.reauthPrompt = true)}>{t.action}</Button>
		</div>
	</div>
{/if}
