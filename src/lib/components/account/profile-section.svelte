<script lang="ts">
	import { toast } from 'svelte-sonner';
	import { saveProfile } from '#lib/api/account.js';
	import { auth } from '#lib/auth.svelte.js';
	import { profileSchema } from '#lib/auth-schemas.js';
	import FormField from '#lib/components/app/form-field.svelte';
	import OnlineOnly from '#lib/components/app/online-only.svelte';
	import SectionCard from '#lib/components/app/section-card.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import { fieldErrors } from '#lib/form-errors.js';
	import { DEFAULT_LANGUAGE, LANGUAGES, languageName } from '#lib/languages.js';
	import { isNetworkError, isRateLimited } from '#lib/pb-errors.js';
	import { USER_NAME } from '#lib/rules.js';

	const t = {
		title: 'Profile',
		description: 'Your account name. In each group you appear under the name of your participant.',
		name: 'Name',
		language: 'Language',
		save: 'Save profile',
		saved: 'Profile saved',
		offline: 'Saving your profile needs a connection.',
		network: "Couldn't reach the server. Check your connection and try again.",
		rateLimited: 'Too many requests. Wait a moment and try again.',
		failed: "Couldn't save your profile. Try again.",
		errors: {
			nameRequired: 'Enter your name.',
			nameTooLong: `Use at most ${USER_NAME.max} characters.`
		} as Record<string, string>
	};

	let values = $state({
		name: auth.user?.name ?? '',
		locale: auth.user?.locale || DEFAULT_LANGUAGE
	});
	let errors = $state<Record<string, string>>({});
	let submitting = $state(false);

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const parsed = profileSchema.safeParse(values);
		if (!parsed.success) {
			errors = fieldErrors(parsed.error);
			return;
		}
		errors = {};
		submitting = true;
		try {
			await saveProfile(auth.user!.id, parsed.data);
			values.name = parsed.data.name;
			toast.success(t.saved);
		} catch (err) {
			if (isNetworkError(err)) toast.error(t.network);
			else if (isRateLimited(err)) toast.error(t.rateLimited);
			else toast.error(t.failed);
		} finally {
			submitting = false;
		}
	}
</script>

<SectionCard title={t.title} description={t.description}>
	<form class="flex flex-col gap-4" novalidate onsubmit={submit}>
		<FormField id="profile-name" label={t.name} error={t.errors[errors.name] ?? ''}>
			{#snippet children({ id, invalid, describedBy })}
				<Input
					{id}
					bind:value={values.name}
					autocomplete="name"
					class="sm:max-w-80"
					aria-invalid={invalid}
					aria-describedby={describedBy}
				/>
			{/snippet}
		</FormField>
		<div class="flex flex-col gap-1.5">
			<Label for="profile-language">{t.language}</Label>
			<Select.Root type="single" bind:value={values.locale}>
				<Select.Trigger id="profile-language" class="w-full sm:w-80">
					{languageName(values.locale)}
				</Select.Trigger>
				<Select.Content>
					{#each LANGUAGES as language (language.code)}
						<Select.Item value={language.code} label={language.name} />
					{/each}
				</Select.Content>
			</Select.Root>
		</div>
		<div>
			<OnlineOnly reason={t.offline} note>
				{#snippet children({ disabled })}
					<Button type="submit" disabled={submitting || disabled}>
						{#if submitting}<Spinner />{/if}
						{t.save}
					</Button>
				{/snippet}
			</OnlineOnly>
		</div>
	</form>
</SectionCard>
