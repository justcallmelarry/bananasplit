<script lang="ts">
	import type { Snippet } from 'svelte';
	import SectionCard from '#lib/components/app/section-card.svelte';
	import { connectivity } from '#lib/connectivity/connectivity.svelte.js';
	import { m } from '#lib/i18n/index.svelte.js';

	/**
	 * The Danger zone card that ends a settings page, holding `DangerZoneRow`s. The rows share one
	 * grid, so every button is as wide as the widest. Offline, one line explains all of them.
	 */
	let { children }: { children: Snippet } = $props();
</script>

<SectionCard title={m('SettingsPage.danger.title')} class="border-destructive/40">
	<div class="grid grid-cols-[1fr_auto] divide-y" data-testid="danger-zone">
		{@render children()}
	</div>
	{#if !connectivity.online}
		<p class="mt-3 text-sm text-muted-foreground" data-testid="online-only-note">
			{m('OnlineOnly.note', { reason: m('SettingsPage.danger.offline') })}
		</p>
	{/if}
</SectionCard>
