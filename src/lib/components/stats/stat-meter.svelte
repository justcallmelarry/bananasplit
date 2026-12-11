<script lang="ts">
	/** A horizontal bar for `ratio` (0 to 1) of its track; the colour is a `--chart-N` token. */
	let { ratio, color }: { ratio: number; color: string } = $props();
</script>

<div class="h-2 overflow-hidden rounded-full bg-muted" aria-hidden="true">
	<div
		class="h-full rounded-full"
		style:width={`${Math.max(0, Math.min(1, ratio)) * 100}%`}
		style:background-color={color}
	></div>
</div>
