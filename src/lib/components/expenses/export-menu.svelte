<script lang="ts">
	import { m } from '#lib/i18n/index.svelte.js';
	import { Download, FileJson, FileSpreadsheet } from '@lucide/svelte';
	import { toast } from 'svelte-sonner';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import { downloadFile } from '#lib/export/download.js';
	import { buildCsv, buildJson, type ExportData } from '#lib/export/expense-export.js';
	import { exportFilename } from '#lib/export/filename.js';
	import { todayDateOnly } from '#lib/format.js';

	/**
	 * Saves what the group shows as a file; it reads the device's copy, so it works offline. The
	 * JSON also holds the whole activity log: with a connection `loadActivities` fetches the entries
	 * older than the device's copy first, without one the file says so and has what the device has.
	 */
	let {
		data,
		loadActivities
	}: {
		data: ExportData;
		loadActivities?: () => Promise<{ activities: ExportData['activities']; complete: boolean }>;
	} = $props();

	let preparing = $state(false);

	async function save(kind: 'csv' | 'json') {
		preparing = true;
		try {
			let source = data;
			if (kind === 'json' && loadActivities) {
				const { activities, complete } = await loadActivities();
				source = { ...data, activities };
				if (!complete) toast.warning(m('ExportMenu.partial'));
			}
			const filename = exportFilename(source.group.name, todayDateOnly(), kind);
			if (kind === 'csv') downloadFile(filename, buildCsv(source), 'text/csv;charset=utf-8');
			else
				downloadFile(
					filename,
					buildJson(source, new Date().toISOString()),
					'application/json;charset=utf-8'
				);
		} catch {
			toast.error(m('ExportMenu.failed'));
		} finally {
			preparing = false;
		}
	}
</script>

<DropdownMenu.DropdownMenu>
	<DropdownMenu.DropdownMenuTrigger>
		{#snippet child({ props })}
			<Button
				{...props}
				variant="outline"
				size="sm"
				data-testid="export-menu"
				disabled={preparing}
				aria-busy={preparing}
			>
				{#if preparing}<Spinner />{:else}<Download />{/if}
				{preparing ? m('ExportMenu.preparing') : m('ExportMenu.label')}
			</Button>
		{/snippet}
	</DropdownMenu.DropdownMenuTrigger>
	<DropdownMenu.DropdownMenuContent align="end">
		<DropdownMenu.DropdownMenuItem onSelect={() => save('csv')}>
			<FileSpreadsheet />
			{m('ExportMenu.csv')}
		</DropdownMenu.DropdownMenuItem>
		<DropdownMenu.DropdownMenuItem onSelect={() => save('json')}>
			<FileJson />
			{m('ExportMenu.json')}
		</DropdownMenu.DropdownMenuItem>
	</DropdownMenu.DropdownMenuContent>
</DropdownMenu.DropdownMenu>
