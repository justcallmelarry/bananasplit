<script lang="ts" module>
	export type Status = 'active' | 'paused' | 'ended' | 'pending' | 'automatic';
</script>

<script lang="ts">
	import { CircleCheck, CircleDashed, CirclePause, CircleStop, Repeat } from '@lucide/svelte';
	import { cn } from '#lib/utils.js';

	/** Status with an icon and a label, so colour is never the only signal. */
	let {
		status,
		label,
		class: className
	}: { status: Status; label?: string; class?: string } = $props();

	const styles = {
		active: { icon: CircleCheck, text: 'Active', class: 'text-success' },
		paused: { icon: CirclePause, text: 'Paused', class: 'text-warning' },
		ended: { icon: CircleStop, text: 'Ended', class: 'text-muted-foreground' },
		pending: { icon: CircleDashed, text: 'Not synced', class: 'text-pending' },
		automatic: { icon: Repeat, text: 'Automatic', class: 'text-automatic' }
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
	{label ?? style.text}
</span>
