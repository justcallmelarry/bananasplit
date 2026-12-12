<script lang="ts">
	import { m } from '#lib/i18n/index.svelte.js';
	import SectionCard from '#lib/components/app/section-card.svelte';
	import { Label } from '#lib/components/ui/label/index.js';
	import { Switch } from '#lib/components/ui/switch/index.js';
	import { liveNotices } from '#lib/live-notices.svelte.js';
</script>

<SectionCard title={m('LiveNotices.title')} description={m('LiveNotices.description')}>
	<div class="flex items-center gap-3">
		<Switch
			id="live-notices"
			checked={liveNotices.enabled}
			onCheckedChange={(checked) => liveNotices.set(checked)}
		/>
		<Label for="live-notices">{m('LiveNotices.label')}</Label>
	</div>
</SectionCard>
