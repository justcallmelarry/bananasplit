<script lang="ts">
	import { m, mTry } from '#lib/i18n/index.svelte.js';
	import { goto } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import { ImportRowsError, importFromSpliit, type ImportReport } from '#lib/api/import.js';
	import InlineError from '#lib/components/app/inline-error.svelte';
	import OnlineOnly from '#lib/components/app/online-only.svelte';
	import PageHeader from '#lib/components/app/page-header.svelte';
	import SectionCard from '#lib/components/app/section-card.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import * as RadioGroup from '#lib/components/ui/radio-group/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import { formatDateOnly } from '#lib/format.js';
	import { formatPrefs } from '#lib/format-prefs.svelte.js';
	import {
		MAX_IMPORT_EXPENSES,
		parseSpliitExport,
		summarize,
		type RowProblem,
		type SpliitExport
	} from '#lib/import/spliit.js';
	import { errorStatus, isNetworkError, isRateLimited, pbFieldCodes } from '#lib/pb-errors.js';
	import { repo } from '#lib/repo/index.js';

	const NEW = 'new';

	let raw = $state<unknown>(null);
	let data = $state<SpliitExport | null>(null);
	let unreadable = $state(0);
	let readError = $state<string | null>(null);
	let target = $state(NEW);
	let me = $state('');
	let busy = $state(false);
	let problems = $state<{ rows: RowProblem[]; count: number } | null>(null);
	let fieldProblem = $state<string | null>(null);

	const summary = $derived(data ? summarize(data) : null);
	const locale = $derived(formatPrefs.formatLocale ?? 'en');
	const day = (date: string) => formatDateOnly(date, locale, { dateStyle: 'medium' });
	const groups = $derived(repo.groups.groups.filter((group) => !group.delete_at));
	const targetName = $derived(groups.find((group) => group.id === target)?.name ?? '');
	const intoNew = $derived(target === NEW);
	const ready = $derived(data !== null && (intoNew ? me !== '' : target !== ''));

	async function pick(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		raw = null;
		data = null;
		readError = null;
		problems = null;
		fieldProblem = null;
		me = '';
		if (!file) return;
		let json: unknown;
		try {
			json = JSON.parse(await file.text());
		} catch {
			readError = 'notAnExport';
			return;
		}
		const parsed = parseSpliitExport(json);
		if (!parsed.ok) {
			readError = parsed.error;
			return;
		}
		raw = json;
		data = parsed.data;
		unreadable = parsed.rejected.length;
	}

	const readMessage = (error: string) =>
		error === 'tooManyExpenses'
			? m('ImportSpliit.readErrors.tooManyExpenses', { max: MAX_IMPORT_EXPENSES })
			: error === 'noParticipants'
				? m('ImportSpliit.readErrors.noParticipants')
				: m('ImportSpliit.readErrors.notAnExport');

	const rowReason = (row: RowProblem) => {
		const field = Object.keys(row.errors)[0]?.split('.')[0] ?? '';
		return mTry(`ImportSpliit.rowErrors.${field}`) ?? m('ImportSpliit.rowErrors.other');
	};

	function fail(err: unknown) {
		if (err instanceof ImportRowsError) {
			problems = { rows: err.rows, count: err.rowCount };
			return;
		}
		const codes = pbFieldCodes(err);
		if (errorStatus(err) === 413 || codes.data === 'tooManyExpenses') {
			fieldProblem = m('ImportSpliit.errors.tooLarge', { max: MAX_IMPORT_EXPENSES });
		} else if (codes.data) fieldProblem = readMessage(codes.data);
		else if (codes.me) fieldProblem = m('ImportSpliit.errors.meRequired');
		else if (codes.currency === 'mismatch') fieldProblem = m('ImportSpliit.errors.currency');
		else if (Object.keys(codes).length) fieldProblem = m('ImportSpliit.errors.fields');
		else if (isNetworkError(err)) toast.error(m('ImportSpliit.errors.network'));
		else if (isRateLimited(err)) toast.error(m('ImportSpliit.errors.rateLimited'));
		else toast.error(m('ImportSpliit.errors.failed'));
	}

	function summaryToast(report: ImportReport) {
		const parts = [m('ImportSpliit.done', { count: report.created })];
		if (report.exists > 0) parts.push(m('ImportSpliit.doneExisting', { count: report.exists }));
		if (report.deleted > 0) parts.push(m('ImportSpliit.doneDeleted', { count: report.deleted }));
		if (report.skippedCount > 0) {
			parts.push(m('ImportSpliit.doneSkipped', { count: report.skippedCount }));
		}
		toast.success(parts.join(' '));
	}

	async function run(skipInvalid = false) {
		if (!ready || busy) return;
		busy = true;
		problems = skipInvalid ? problems : null;
		fieldProblem = null;
		try {
			const report = await importFromSpliit({
				data: raw,
				...(intoNew ? { me } : { groupId: target }),
				skipInvalid
			});
			summaryToast(report);
			void repo.groups.refresh();
			await goto(`/groups/${report.groupId}/expenses`);
		} catch (err) {
			fail(err);
		} finally {
			busy = false;
		}
	}
</script>

<svelte:head><title>{m('PageTitle.importSpliit')}</title></svelte:head>

<PageHeader
	title={m('ImportSpliit.title')}
	description={m('ImportSpliit.description')}
	back="/groups/new"
/>

<div class="flex max-w-2xl flex-col gap-6">
	<SectionCard>
		<div class="flex flex-col gap-2">
			<Label for="spliit-file">{m('ImportSpliit.file')}</Label>
			<Input
				id="spliit-file"
				type="file"
				accept="application/json,.json"
				data-testid="spliit-file"
				onchange={pick}
			/>
			<p class="text-sm text-muted-foreground">{m('ImportSpliit.fileHelp')}</p>
			{#if readError}
				<InlineError message={readMessage(readError)} />
			{/if}
		</div>
	</SectionCard>

	{#if data && summary}
		<SectionCard title={data.name} description={data.information || undefined}>
			<ul class="flex flex-col gap-1 text-sm" data-testid="spliit-preview">
				<li>
					{summary.expenses === 0
						? m('ImportSpliit.noExpenses')
						: m('ImportSpliit.expenses', {
								count: summary.expenses,
								from: day(summary.firstDate),
								to: day(summary.lastDate)
							})}
				</li>
				<li>
					{m('ImportSpliit.participants', {
						count: data.participants.length,
						names: data.participants.map((p) => p.name).join(', ')
					})}
				</li>
				<li>{m('ImportSpliit.currency', { currency: data.currencyCode || data.currency })}</li>
			</ul>
			<ul class="mt-3 flex flex-col gap-1 text-sm text-muted-foreground">
				{#if summary.recurring > 0}
					<li>{m('ImportSpliit.recurring', { count: summary.recurring })}</li>
				{/if}
				{#if unreadable > 0}
					<li>{m('ImportSpliit.unreadable', { count: unreadable })}</li>
				{/if}
				<li>{m('ImportSpliit.log')}</li>
			</ul>
		</SectionCard>

		<SectionCard title={m('ImportSpliit.where')}>
			<RadioGroup.Root bind:value={target} class="gap-2">
				<Label
					class="flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-3 font-normal has-data-checked:border-primary has-data-checked:bg-accent"
				>
					<RadioGroup.Item value={NEW} data-testid="target-new" />
					{m('ImportSpliit.newGroup')}
				</Label>
				{#if groups.length > 0}
					<Label
						class="flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-3 font-normal has-data-checked:border-primary has-data-checked:bg-accent"
					>
						<RadioGroup.Item value={groups[0].id} data-testid="target-existing" />
						{m('ImportSpliit.existingGroup')}
					</Label>
				{/if}
			</RadioGroup.Root>

			{#if intoNew}
				<fieldset class="mt-4 flex flex-col gap-2">
					<legend class="mb-1 text-sm font-medium">{m('ImportSpliit.who')}</legend>
					<RadioGroup.Root bind:value={me} class="gap-2" data-testid="spliit-me">
						{#each data.participants as participant (participant.id)}
							<Label
								class="flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-3 font-normal has-data-checked:border-primary has-data-checked:bg-accent"
							>
								<RadioGroup.Item value={participant.id} />
								{participant.name}
							</Label>
						{/each}
					</RadioGroup.Root>
				</fieldset>
			{:else}
				<div class="mt-4 flex flex-col gap-1.5">
					<Label for="spliit-group">{m('ImportSpliit.group')}</Label>
					<Select.Root type="single" bind:value={target}>
						<Select.Trigger id="spliit-group" class="w-full sm:w-80" data-testid="spliit-group">
							{targetName}
						</Select.Trigger>
						<Select.Content>
							{#each groups as group (group.id)}
								<Select.Item value={group.id} label={group.name} />
							{/each}
						</Select.Content>
					</Select.Root>
					<p class="text-sm text-muted-foreground">{m('ImportSpliit.existingHelp')}</p>
				</div>
			{/if}
		</SectionCard>

		{#if fieldProblem}
			<InlineError message={fieldProblem} />
		{/if}

		{#if problems}
			<SectionCard
				title={m('ImportSpliit.problemsTitle', { count: problems.count })}
				description={m('ImportSpliit.problemsHelp')}
			>
				<ul class="flex flex-col gap-1 text-sm" data-testid="spliit-problems">
					{#each problems.rows as row (row.index)}
						<li>
							<span class="font-medium">
								{row.title || m('ImportSpliit.untitled', { n: row.index + 1 })}
							</span>
							<span class="text-muted-foreground"> · {rowReason(row)}</span>
						</li>
					{/each}
				</ul>
				{#if problems.count > problems.rows.length}
					<p class="mt-2 text-sm text-muted-foreground">
						{m('ImportSpliit.problemsMore', { count: problems.count - problems.rows.length })}
					</p>
				{/if}
				<div class="mt-4">
					<OnlineOnly reason={m('ImportSpliit.offline')}>
						{#snippet children({ disabled })}
							<Button
								variant="outline"
								disabled={disabled || busy}
								data-testid="spliit-skip"
								onclick={() => run(true)}
							>
								{m('ImportSpliit.skipThese')}
							</Button>
						{/snippet}
					</OnlineOnly>
				</div>
			</SectionCard>
		{/if}

		<div>
			<OnlineOnly reason={m('ImportSpliit.offline')} note>
				{#snippet children({ disabled })}
					<Button
						disabled={disabled || busy || !ready}
						data-testid="spliit-import"
						onclick={() => run()}
					>
						{#if busy}<Spinner />{/if}
						{busy ? m('ImportSpliit.importing') : m('ImportSpliit.import')}
					</Button>
				{/snippet}
			</OnlineOnly>
		</div>
	{/if}
</div>
