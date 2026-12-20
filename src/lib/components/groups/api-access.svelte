<script lang="ts">
	import { copyText } from '#lib/clipboard.js';
	import { m } from '#lib/i18n/index.svelte.js';
	import { Check, Copy, ExternalLink } from '@lucide/svelte';
	import { toast } from 'svelte-sonner';
	import OnlineOnly from '#lib/components/app/online-only.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { API_DOCS_URL, apiExample } from '#lib/api/api-example.js';

	let {
		groupId,
		currency,
		currencyCode,
		participantNames
	}: {
		groupId: string;
		currency: string;
		currencyCode: string | null | undefined;
		participantNames: string[];
	} = $props();

	const uid = $props.id();
	const headingId = `${uid}-title`;

	const baseUrl = $derived(location.origin);
	const example = $derived(
		apiExample({ baseUrl, groupId, currency, currencyCode, participantNames })
	);

	let copied = $state(false);
	let copiedTimer: ReturnType<typeof setTimeout> | undefined;

	async function copy() {
		if (!(await copyText(example))) {
			toast.error(m('ApiAccess.copyFailed'));
			return;
		}
		toast.success(m('ApiAccess.copied'));
		copied = true;
		clearTimeout(copiedTimer);
		copiedTimer = setTimeout(() => (copied = false), 3000);
	}
</script>

<section class="flex flex-col gap-4" aria-labelledby={headingId}>
	<div class="flex flex-col gap-1">
		<h3 id={headingId} class="text-sm font-semibold">{m('ApiAccess.title')}</h3>
		<p class="text-sm text-muted-foreground">{m('ApiAccess.description')}</p>
	</div>
	<OnlineOnly reason={m('ApiAccess.offline')} note>
		{#snippet children({ disabled })}
			<div class="flex flex-col gap-4" data-testid="api-access">
				<div class="grid gap-3 sm:grid-cols-2">
					<label class="flex flex-col gap-1 text-sm font-medium">
						{m('ApiAccess.baseUrl')}
						<Input readonly value={baseUrl} onfocus={(e) => e.currentTarget.select()} {disabled} />
					</label>
					<label class="flex flex-col gap-1 text-sm font-medium">
						{m('ApiAccess.groupId')}
						<Input readonly value={groupId} onfocus={(e) => e.currentTarget.select()} {disabled} />
					</label>
				</div>
				<!-- A scrollable region must be reachable by keyboard so the example can be read in full. -->
				<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
				<pre
					class="overflow-x-auto rounded-md bg-muted p-3 text-xs"
					role="region"
					tabindex="0"
					aria-label={m('ApiAccess.example')}><code>{example}</code></pre>
				<div class="flex flex-wrap gap-2">
					<Button variant="outline" {disabled} onclick={copy}>
						{#if copied}<Check />{:else}<Copy />{/if}
						{m('ApiAccess.copy')}
					</Button>
					<Button variant="outline" href={API_DOCS_URL} target="_blank" rel="noopener noreferrer">
						<ExternalLink />
						{m('ApiAccess.docs')}
					</Button>
				</div>
			</div>
		{/snippet}
	</OnlineOnly>
</section>
