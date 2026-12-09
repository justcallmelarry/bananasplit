<script lang="ts">
	import { MARK } from '#lib/brand/mark.js';
	import { cn } from '#lib/utils.js';

	let { class: className }: { class?: string } = $props();
	const id = $props.id();
</script>

<!-- The cuts are transparent (a mask), so the mark works on any surface; colours are tokens. -->
<svg viewBox="0 0 48 48" class={cn('size-8', className)} aria-hidden="true">
	<defs>
		<clipPath id="{id}-body"><path d={MARK.body} /></clipPath>
		<mask id="{id}-cuts" maskUnits="userSpaceOnUse" x="0" y="0" width="48" height="48">
			<rect width="48" height="48" fill="white" />
			<path d={MARK.cuts} stroke="black" stroke-width="2.6" />
		</mask>
	</defs>
	<g mask="url(#{id}-cuts)">
		<path d={MARK.body} class="fill-primary" />
		<path
			d={MARK.shade}
			clip-path="url(#{id}-body)"
			class="fill-none stroke-foreground/15"
			stroke-width="5"
		/>
		<path
			d={MARK.body}
			class="fill-none stroke-foreground"
			stroke-width="2.2"
			stroke-linejoin="round"
		/>
		<path d={MARK.stem} class="fill-foreground" />
	</g>
</svg>
