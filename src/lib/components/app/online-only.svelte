<script lang="ts">
	import { m } from '#lib/i18n/index.svelte.js';
	import type { Snippet } from 'svelte';
	import { connectivity } from '#lib/connectivity/connectivity.svelte.js';

	/**
	 * Wraps a control that only works with a connection (group settings, members, invites, account,
	 * AI, exchange rates). The control gets `disabled` from the snippet; while offline the wrapper
	 * explains why on hover (`title`, which a disabled control cannot show itself) and with `note`
	 * in plain text under it for touch screens and keyboards.
	 */
	let {
		reason,
		note = false,
		children
	}: {
		reason?: string;
		note?: boolean;
		children: Snippet<[{ disabled: boolean }]>;
	} = $props();

	const offline = $derived(!connectivity.online);
</script>

{#if offline}
	<span class="inline-flex" title={reason ?? m('OnlineOnly.reason')} data-testid="online-only">
		{@render children({ disabled: true })}
	</span>
	{#if note}
		<p class="mt-2 text-sm text-muted-foreground" data-testid="online-only-note">
			{m('OnlineOnly.note', { reason: reason ?? m('OnlineOnly.reason') })}
		</p>
	{/if}
{:else}
	{@render children({ disabled: false })}
{/if}
