<script lang="ts">
	import { goto } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import { createGroup } from '#lib/api/groups.js';
	import { auth } from '#lib/auth.svelte.js';
	import PageHeader from '#lib/components/app/page-header.svelte';
	import SectionCard from '#lib/components/app/section-card.svelte';
	import GroupForm, {
		type GroupFormInitial,
		type GroupFormSubmit
	} from '#lib/components/groups/group-form.svelte';
	import { config } from '#lib/config.svelte.js';
	import { getCurrency } from '#lib/currency.js';
	import { isNetworkError, isRateLimited, pbFieldCodes } from '#lib/pb-errors.js';

	const t = {
		title: 'New group',
		description: 'Add everyone who shares costs. Friends can join later with an invite link.',
		submit: 'Create group',
		network: "Couldn't reach the server. Creating a group needs a connection.",
		rateLimited: 'Too many requests. Wait a moment and try again.',
		failed: "Couldn't create the group. Try again."
	};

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
			if (isNetworkError(err)) toast.error(t.network);
			else if (isRateLimited(err)) toast.error(t.rateLimited);
			else toast.error(t.failed);
		}
	};
</script>

<svelte:head><title>New group · bananasplit</title></svelte:head>

<PageHeader title={t.title} description={t.description} back="/groups" />
<SectionCard>
	<GroupForm {initial} submitLabel={t.submit} onsubmit={submit} />
</SectionCard>
