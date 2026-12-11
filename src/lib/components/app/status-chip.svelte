<script lang="ts" module>
	import { m } from '#lib/i18n/index.svelte.js';
	export type Status =
		'active' | 'paused' | 'ended' | 'pending' | 'automatic' | 'failed' | 'conflict';
</script>

<script lang="ts">
	import {
		CircleAlert,
		CircleCheck,
		CircleDashed,
		CirclePause,
		CircleStop,
		GitMerge,
		Repeat
	} from '@lucide/svelte';
	import { cn } from '#lib/utils.js';

	/** Status with an icon and a label, so colour is never the only signal. */
	let {
		status,
		label,
		class: className
	}: { status: Status; label?: string; class?: string } = $props();

	const styles = {
		active: { icon: CircleCheck, class: 'text-success' },
		paused: { icon: CirclePause, class: 'text-warning' },
		ended: { icon: CircleStop, class: 'text-muted-foreground' },
		pending: { icon: CircleDashed, class: 'text-pending' },
		automatic: { icon: Repeat, class: 'text-automatic' },
		failed: { icon: CircleAlert, class: 'text-destructive' },
		conflict: { icon: GitMerge, class: 'text-warning' }
	} as const;
	const style = $derived(styles[status]);
</script>

<span
	class={cn(
		'inline-flex h-5 shrink-0 items-center gap-1 rounded-full border px-2 text-xs font-medium whitespace-nowrap',
		style.class,
		className
	)}
>
	<style.icon class="size-3" aria-hidden="true" />
	{label ?? m(`StatusChip.${status}`)}
</span>
