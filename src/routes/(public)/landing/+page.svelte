<script lang="ts">
	import { onMount } from 'svelte';
	import {
		Code,
		Coins,
		Handshake,
		Repeat,
		ScanLine,
		Split,
		UserPlus,
		WifiOff
	} from '@lucide/svelte';
	import type { Component } from 'svelte';
	import { config } from '#lib/config.svelte.js';
	import LandingActions from '#lib/components/landing/landing-actions.svelte';
	import { m } from '#lib/i18n/index.svelte.js';
	import {
		FEATURE_KEYS,
		REPOSITORY_URL,
		STEP_KEYS,
		type FeatureKey
	} from '#lib/landing/content.js';

	const icons: Record<FeatureKey, Component> = {
		split: Split,
		settle: Handshake,
		offline: WifiOff,
		currency: Coins,
		recurring: Repeat,
		receipt: ScanLine,
		invite: UserPlus
	};

	// The receipt feature depends on the deployment. The prerendered page does not list it, and the
	// client adds it after mount so hydration matches the HTML it was given.
	let mounted = $state(false);
	onMount(() => (mounted = true));

	const features = $derived(
		FEATURE_KEYS.filter(
			(feature) => feature !== 'receipt' || (mounted && config.current.enableReceiptExtract)
		)
	);
</script>

<svelte:head>
	<title>{m('Landing.metaTitle')}</title>
	<meta name="description" content={m('Landing.metaDescription')} />
	<meta name="robots" content="index, follow" />
</svelte:head>

<div class="-mx-4 -mt-6 bg-muted px-4 py-12 sm:py-16">
	<div class="mx-auto max-w-2xl text-center">
		<h1 class="text-3xl font-semibold sm:text-4xl">{m('Landing.hero.title')}</h1>
		<p class="mt-4 text-base text-muted-foreground sm:text-lg">{m('Landing.hero.description')}</p>
		<div class="mt-6 flex justify-center"><LandingActions /></div>
	</div>
</div>

<section class="mt-12" aria-labelledby="features-title">
	<h2 id="features-title" class="text-2xl font-semibold">{m('Landing.featuresTitle')}</h2>
	<ul class="mt-6 grid gap-4 sm:grid-cols-2">
		{#each features as feature (feature)}
			{@const Icon = icons[feature]}
			<li class="flex gap-4 rounded-xl border bg-card p-4 sm:p-5">
				<span
					class="flex size-10 shrink-0 items-center justify-center rounded-full bg-accent text-accent-foreground"
				>
					<Icon class="size-5" aria-hidden="true" />
				</span>
				<div>
					<h3 class="font-semibold">{m(`Landing.features.${feature}.title`)}</h3>
					<p class="mt-1 text-sm text-muted-foreground">{m(`Landing.features.${feature}.body`)}</p>
				</div>
			</li>
		{/each}
	</ul>
</section>

<section class="mt-12" aria-labelledby="steps-title">
	<h2 id="steps-title" class="text-2xl font-semibold">{m('Landing.stepsTitle')}</h2>
	<ol class="mt-6 grid gap-4 sm:grid-cols-3">
		{#each STEP_KEYS as step, index (step)}
			<li class="rounded-xl border bg-card p-4 sm:p-5">
				<span
					class="flex size-8 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground"
					aria-hidden="true"
				>
					{index + 1}
				</span>
				<h3 class="mt-3 font-semibold">{m(`Landing.steps.${step}.title`)}</h3>
				<p class="mt-1 text-sm text-muted-foreground">{m(`Landing.steps.${step}.body`)}</p>
			</li>
		{/each}
	</ol>
</section>

<section class="mt-12 rounded-xl border bg-card p-6 text-center sm:p-8">
	<h2 class="text-2xl font-semibold">{m('Landing.closing.title')}</h2>
	<p class="mt-2 text-muted-foreground">{m('Landing.closing.description')}</p>
	<div class="mt-5 flex justify-center"><LandingActions /></div>
</section>

<footer class="mt-12 border-t py-6 text-sm text-muted-foreground">
	<div class="flex flex-wrap items-center justify-between gap-3">
		<p>{m('Landing.footer.about')}</p>
		<a
			href={REPOSITORY_URL}
			rel="noopener"
			class="inline-flex items-center gap-2 rounded-md text-link underline underline-offset-4"
		>
			<Code class="size-4" aria-hidden="true" />
			{m('Landing.actions.source')}
		</a>
	</div>
</footer>
