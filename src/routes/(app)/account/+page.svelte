<script lang="ts">
	import { m } from '#lib/i18n/index.svelte.js';
	import DangerSection from '#lib/components/account/danger-section.svelte';
	import EmailSection from '#lib/components/account/email-section.svelte';
	import PasswordSection from '#lib/components/account/password-section.svelte';
	import ProfileSection from '#lib/components/account/profile-section.svelte';
	import SessionsSection from '#lib/components/account/sessions-section.svelte';
	import LiveNoticesSection from '#lib/components/account/live-notices-section.svelte';
	import PushDefaultsSection from '#lib/components/account/push-defaults-section.svelte';
	import PushSection from '#lib/components/account/push-section.svelte';
	import FormatSettings from '#lib/components/app/format-settings.svelte';
	import SectionCard from '#lib/components/app/section-card.svelte';
</script>

<svelte:head><title>{m('AccountPage.title')} · bananasplit</title></svelte:head>

<h1 class="text-2xl font-bold tracking-tight">{m('AccountPage.title')}</h1>

<div class="mt-6 flex max-w-2xl flex-col gap-6">
	<ProfileSection />
	<SectionCard title={m('AccountPage.format')} description={m('AccountPage.formatDescription')}>
		<FormatSettings />
	</SectionCard>
	<LiveNoticesSection />
	<PushSection />
	<PushDefaultsSection />
	<EmailSection />
	<PasswordSection />
	<SessionsSection />
	<DangerSection />
</div>
