<script lang="ts">
	import { m } from '#lib/i18n/index.svelte.js';
	import * as Table from '#lib/components/ui/table/index.js';

	/**
	 * The values behind a chart as a table, which is also the keyboard and screen reader way into
	 * a bar's expenses: the first cell of each row is a button.
	 */
	let {
		headers,
		rows
	}: {
		headers: string[];
		rows: { key: string; label: string; openLabel: string; cells: string[]; onopen: () => void }[];
	} = $props();
</script>

<details class="mt-3 text-sm">
	<summary class="cursor-pointer text-muted-foreground">{m('StatsPage.table.show')}</summary>
	<div class="mt-2 overflow-x-auto">
		<Table.Root>
			<Table.Header>
				<Table.Row>
					{#each headers as header, index (index)}
						<Table.Head class={index > 0 ? 'text-end' : undefined}>{header}</Table.Head>
					{/each}
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each rows as row (row.key)}
					<Table.Row>
						<Table.Cell>
							<button
								type="button"
								class="rounded-sm text-start underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
								aria-label={row.openLabel}
								onclick={row.onopen}
							>
								{row.label}
							</button>
						</Table.Cell>
						{#each row.cells as cell, index (index)}
							<Table.Cell class="text-end tabular-nums">{cell}</Table.Cell>
						{/each}
					</Table.Row>
				{/each}
			</Table.Body>
		</Table.Root>
	</div>
</details>
