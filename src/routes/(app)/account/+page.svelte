<script lang="ts">
	import DangerSection from '#lib/components/account/danger-section.svelte';
	import EmailSection from '#lib/components/account/email-section.svelte';
	import PasswordSection from '#lib/components/account/password-section.svelte';
	import ProfileSection from '#lib/components/account/profile-section.svelte';
	import SessionsSection from '#lib/components/account/sessions-section.svelte';
	import FormatSettings from '#lib/components/app/format-settings.svelte';
	import SectionCard from '#lib/components/app/section-card.svelte';

	const t = {
		title: 'Account',
		format: 'Regional format',
		formatDescription:
			'How amounts, numbers and dates are written for you. It follows your account.'
	};
</script>

<svelte:head><title>{t.title} · bananasplit</title></svelte:head>

<h1 class="text-2xl font-bold tracking-tight">{t.title}</h1>

<div class="mt-6 flex max-w-2xl flex-col gap-6">
	<ProfileSection />
	<SectionCard title={t.format} description={t.formatDescription}>
		<FormatSettings />
	</SectionCard>
	<EmailSection />
	<PasswordSection />
	<SessionsSection />
	<DangerSection />
</div>
