<script lang="ts">
	import { m, mTry } from '#lib/i18n/index.svelte.js';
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
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import { fieldErrors } from '#lib/form-errors.js';
	import LocaleSwitcher from '#lib/components/app/locale-switcher.svelte';
	import { isNetworkError, isRateLimited } from '#lib/pb-errors.js';
	import { USER_NAME } from '#lib/rules.js';

	let values = $state({ name: auth.user?.name ?? '' });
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
			toast.success(m('ProfileSection.saved'));
		} catch (err) {
			if (isNetworkError(err)) toast.error(m('ProfileSection.network'));
			else if (isRateLimited(err)) toast.error(m('ProfileSection.rateLimited'));
			else toast.error(m('ProfileSection.failed'));
		} finally {
			submitting = false;
		}
	}
</script>

<SectionCard title={m('ProfileSection.title')} description={m('ProfileSection.description')}>
	<form class="flex flex-col gap-4" novalidate onsubmit={submit}>
		<FormField
			id="profile-name"
			label={m('ProfileSection.name')}
			error={mTry(`ProfileSection.errors.${errors.name}`, { max: USER_NAME.max }) ?? ''}
		>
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
			<Label for="profile-language">{m('ProfileSection.language')}</Label>
			<LocaleSwitcher id="profile-language" />
		</div>
		<div>
			<OnlineOnly reason={m('ProfileSection.offline')} note>
				{#snippet children({ disabled })}
					<Button type="submit" disabled={submitting || disabled}>
						{#if submitting}<Spinner />{/if}
						{m('ProfileSection.save')}
					</Button>
				{/snippet}
			</OnlineOnly>
		</div>
	</form>
</SectionCard>
