<script lang="ts">
	import { m } from '#lib/i18n/index.svelte.js';
	import ChoiceChips from '#lib/components/app/choice-chips.svelte';
	import DateInput from '#lib/components/app/date-input.svelte';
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
	<ChoiceChips
		label={m('StatsRangeSelector.label')}
		choices={[...STATS_PRESETS, 'custom' as const].map((preset) => ({
			value: preset,
			label: labels[preset]()
		}))}
		value={range.preset}
		onchange={(preset) => {
			if (preset === 'custom') {
				if (range.preset !== 'custom') onchange({ preset: 'custom', from: '', to: '' });
			} else onchange({ preset });
		}}
		testid="stats-range"
	/>
	{#if range.preset === 'custom'}
		<div class="grid grid-cols-2 gap-3 sm:max-w-md">
			<div class="grid gap-1.5">
				<Label for="stats-from">{m('StatsRangeSelector.from')}</Label>
				<DateInput
					id="stats-from"
					value={range.from}
					max={range.to || undefined}
					onchange={(from) => onchange({ ...range, from })}
				/>
			</div>
			<div class="grid gap-1.5">
				<Label for="stats-to">{m('StatsRangeSelector.to')}</Label>
				<DateInput
					id="stats-to"
					value={range.to}
					min={range.from || undefined}
					onchange={(to) => onchange({ ...range, to })}
				/>
			</div>
		</div>
	{/if}
</div>
