<script lang="ts">
	import { cn } from '#lib/utils.js';

	let { class: className }: { class?: string } = $props();
	const id = $props.id();
	const body = 'M5 23C6 36.5 30 44 40.5 15L37 14C30.5 30 14 32 8.5 21C7.5 19.3 4.8 20.3 5 23Z';
</script>

<!-- A banana cut into three pieces: the bill, split. The cuts are transparent, the colours tokens. -->
<svg viewBox="0 0 48 48" class={cn('size-8', className)} aria-hidden="true">
	<defs>
		<clipPath id="{id}-body"><path d={body} /></clipPath>
		<mask id="{id}-cuts" maskUnits="userSpaceOnUse" x="0" y="0" width="48" height="48">
			<rect width="48" height="48" fill="white" />
			<path d="M17.5 24.5L14.5 43M29.5 23L31.5 41" stroke="black" stroke-width="2.6" />
		</mask>
	</defs>
	<g mask="url(#{id}-cuts)">
		<path d={body} class="fill-primary" />
		<path
			d="M3 30C12 42 31 42 43 18"
			clip-path="url(#{id}-body)"
			class="fill-none stroke-foreground/15"
			stroke-width="5"
		/>
		<path d={body} class="fill-none stroke-foreground" stroke-width="2.2" stroke-linejoin="round" />
		<path d="M37.2 14.6L39.6 7.4L42.4 8.4L40.4 15.4Z" class="fill-foreground" />
	</g>
</svg>
