<script lang="ts">
	import { m } from '#lib/i18n/index.svelte.js';
	import { Download, FileJson, FileSpreadsheet } from '@lucide/svelte';
	import { toast } from 'svelte-sonner';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import { downloadFile } from '#lib/export/download.js';
	import { buildCsv, buildJson, type ExportData } from '#lib/export/expense-export.js';
	import { exportFilename } from '#lib/export/filename.js';
	import { todayDateOnly } from '#lib/format.js';

	/** Saves what the group shows as a file; it reads the device's copy, so it works offline. */
	let { data }: { data: ExportData } = $props();

	function save(kind: 'csv' | 'json') {
		try {
			const filename = exportFilename(data.group.name, todayDateOnly(), kind);
			if (kind === 'csv') downloadFile(filename, buildCsv(data), 'text/csv;charset=utf-8');
			else
				downloadFile(
					filename,
					buildJson(data, new Date().toISOString()),
					'application/json;charset=utf-8'
				);
		} catch {
			toast.error(m('ExportMenu.failed'));
		}
	}
</script>

<DropdownMenu.DropdownMenu>
	<DropdownMenu.DropdownMenuTrigger>
		{#snippet child({ props })}
			<Button {...props} variant="outline" size="sm" data-testid="export-menu">
				<Download />
				{m('ExportMenu.label')}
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
