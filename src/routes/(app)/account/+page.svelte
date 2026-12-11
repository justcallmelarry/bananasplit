<script lang="ts">
	import FormatSettings from '#lib/components/app/format-settings.svelte';
	import SectionCard from '#lib/components/app/section-card.svelte';

	const t = {
		title: 'Account',
		soon: 'Profile, email and password settings come in bananasplit#17.',
		format: 'Regional format',
		formatDescription:
			'How amounts, numbers and dates are written for you. It follows your account.'
	};
</script>

<svelte:head><title>{t.title} · bananasplit</title></svelte:head>

<h1 class="text-2xl font-bold tracking-tight">{t.title}</h1>
<p class="mt-2 text-muted-foreground">{t.soon}</p>

<SectionCard title={t.format} description={t.formatDescription} class="mt-6">
	<FormatSettings />
</SectionCard>
