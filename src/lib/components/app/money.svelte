<script lang="ts">
	/** Placeholder until the money library (bananasplit#9) provides locale-aware formatting. */
	let { amount, currency = '$' }: { amount: number; currency?: string } = $props();
</script>

<span class="tabular-nums">{currency}{(amount / 100).toFixed(2)}</span>
