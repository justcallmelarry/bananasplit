<script lang="ts">
	import { m } from '#lib/i18n/index.svelte.js';
	import { goto } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import { createGroup } from '#lib/api/groups.js';
	import { auth } from '#lib/auth.svelte.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import PageHeader from '#lib/components/app/page-header.svelte';
	import SectionCard from '#lib/components/app/section-card.svelte';
	import GroupForm, {
		type GroupFormInitial,
		type GroupFormSubmit
	} from '#lib/components/groups/group-form.svelte';
	import { config } from '#lib/config.svelte.js';
	import { getCurrency } from '#lib/currency.js';
	import { isNetworkError, isRateLimited, pbFieldCodes } from '#lib/pb-errors.js';

	const currency = getCurrency(config.current.defaultCurrencyCode);
	const initial: GroupFormInitial = {
		name: '',
		information: '',
		currency: currency.symbol,
		currencyCode: currency.code,
		participants: [{ name: auth.user?.name ?? '' }, { name: '' }],
		me: 0
	};

	const submit: GroupFormSubmit = async (values, me) => {
		try {
			const id = await createGroup(values, me ?? 0);
			await goto(`/groups/${id}`);
		} catch (err) {
			const codes = pbFieldCodes(err);
			if (Object.keys(codes).length) return codes;
			if (isNetworkError(err)) toast.error(m('NewPage.network'));
			else if (isRateLimited(err)) toast.error(m('NewPage.rateLimited'));
			else toast.error(m('NewPage.failed'));
		}
	};
</script>

<svelte:head><title>{m('PageTitle.newGroup')}</title></svelte:head>

<PageHeader title={m('NewPage.title')} description={m('NewPage.description')} back="/groups" />
<SectionCard>
	<GroupForm {initial} submitLabel={m('Groups.createGroup')} onsubmit={submit} />
</SectionCard>
<p class="mt-4 text-sm text-muted-foreground">
	{m('NewPage.fromSpliit')}
	<Button variant="link" class="h-auto p-0" href="/groups/import" data-testid="import-spliit">
		{m('NewPage.importSpliit')}
	</Button>
</p>
