<script lang="ts">
	import { m } from '#lib/i18n/index.svelte.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { STATS_PRESETS, type StatsPreset, type StatsRange } from '#lib/groups/stats-range.js';

	let {
		range,
		onchange
	}: {
		range: StatsRange;
		onchange: (range: StatsRange) => void;
	} = $props();

	const labels: Record<StatsPreset | 'custom', () => string> = {
		all: () => m('StatsRangeSelector.all'),
		month: () => m('StatsRangeSelector.month'),
		last30: () => m('StatsRangeSelector.last30'),
		year: () => m('StatsRangeSelector.year'),
		custom: () => m('StatsRangeSelector.custom')
	};
</script>

<div class="flex flex-col gap-3">
	<div
		role="group"
		aria-label={m('StatsRangeSelector.label')}
		class="flex flex-wrap gap-1.5"
		data-testid="stats-range"
	>
		{#each [...STATS_PRESETS, 'custom' as const] as preset (preset)}
			<button
				type="button"
				aria-pressed={range.preset === preset}
				class="rounded-full border px-3 py-1.5 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:border-transparent aria-pressed:bg-primary aria-pressed:text-primary-foreground"
				onclick={() => {
					if (preset === 'custom') {
						if (range.preset !== 'custom') onchange({ preset: 'custom', from: '', to: '' });
					} else onchange({ preset });
				}}
			>
				{labels[preset]()}
			</button>
		{/each}
	</div>
	{#if range.preset === 'custom'}
		<div class="grid grid-cols-2 gap-3 sm:max-w-md">
			<div class="grid gap-1.5">
				<Label for="stats-from">{m('StatsRangeSelector.from')}</Label>
				<Input
					id="stats-from"
					type="date"
					value={range.from}
					max={range.to || undefined}
					onchange={(event) => onchange({ ...range, from: event.currentTarget.value })}
				/>
			</div>
			<div class="grid gap-1.5">
				<Label for="stats-to">{m('StatsRangeSelector.to')}</Label>
				<Input
					id="stats-to"
					type="date"
					value={range.to}
					min={range.from || undefined}
					onchange={(event) => onchange({ ...range, to: event.currentTarget.value })}
				/>
			</div>
		</div>
	{/if}
</div>
