<script lang="ts">
	import { m } from '#lib/i18n/index.svelte.js';
	import { ChartColumn, History, Info, Receipt, Scale, Settings } from '@lucide/svelte';
	import type { Component } from 'svelte';
	import { GROUP_TABS, tabPath, type GroupTabKey } from '#lib/groups/shell.js';
	import { cn } from '#lib/utils.js';

	let { groupId, active }: { groupId: string; active: GroupTabKey | null } = $props();

	const icons: Record<GroupTabKey, Component> = {
		expenses: Receipt,
		balances: Scale,
		stats: ChartColumn,
		activity: History,
		information: Info,
		settings: Settings
	};
</script>

<nav aria-label={m('GroupTabs.label')} class="-mx-4 mb-4 overflow-x-auto px-4 pb-1">
	<ul class="flex w-max min-w-full gap-1 rounded-lg bg-muted p-[3px]">
		{#each GROUP_TABS as tab (tab.key)}
			{@const Icon = icons[tab.key]}
			{@const current = tab.key === active}
			<li class="flex-1">
				<a
					href={tabPath(groupId, tab.key)}
					aria-current={current ? 'page' : undefined}
					class={cn(
						'touch-target inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-md border border-transparent px-3 text-sm font-medium whitespace-nowrap transition-colors',
						'focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-1 focus-visible:outline-ring',
						current
							? 'bg-background text-foreground shadow-sm'
							: 'text-muted-foreground hover:text-foreground'
					)}
				>
					<Icon class="size-4" aria-hidden="true" />
					{m(`GroupTabs.${tab.key}`)}
				</a>
			</li>
		{/each}
	</ul>
</nav>
