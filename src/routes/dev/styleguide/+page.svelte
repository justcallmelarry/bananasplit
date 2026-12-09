<script lang="ts">
	import '@fontsource-variable/fredoka';
	import '@fontsource-variable/bricolage-grotesque';
	import '@fontsource-variable/outfit';
	import './palettes.css';
	import { page } from '$app/state';
	import {
		ArrowRight,
		Car,
		Home,
		Plane,
		Repeat,
		ShoppingCart,
		Utensils,
		CloudOff,
		Plus,
		Ticket
	} from '@lucide/svelte';
	import BananaMark from '#lib/components/app/banana-mark.svelte';
	import Money from '#lib/components/app/money.svelte';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { Switch } from '#lib/components/ui/switch/index.js';
	import * as Tabs from '#lib/components/ui/tabs/index.js';
	import { getCurrency } from '#lib/currency.js';

	const palettes = {
		ripe: {
			name: 'A: Ripe',
			display: "'Fredoka Variable', sans-serif",
			ui: "'Inter Variable', sans-serif"
		},
		peel: {
			name: 'B: Peel',
			display: "'Bricolage Grotesque Variable', sans-serif",
			ui: "'Inter Variable', sans-serif"
		},
		split: {
			name: 'C: Split',
			display: "'Outfit Variable', sans-serif",
			ui: "'Outfit Variable', sans-serif"
		}
	} as const;
	type PaletteKey = keyof typeof palettes;

	const selected = $derived(page.url.searchParams.get('palette'));
	const shown = $derived(
		(selected && selected in palettes ? [selected] : Object.keys(palettes)) as PaletteKey[]
	);
	const modes = $derived(
		page.url.searchParams.get('mode') === 'dark'
			? ['dark']
			: page.url.searchParams.get('mode') === 'light'
				? ['light']
				: ['light', 'dark']
	);

	const eur = getCurrency('EUR');
	const expenses = [
		{
			heading: 'This week',
			items: [
				{ icon: Utensils, title: 'Dinner at Taberna', who: 'Paid by Alice for 4', amount: 8640 },
				{
					icon: Car,
					title: 'Fuel',
					who: 'Paid by You for 3',
					amount: 6215,
					chip: 'pending' as const
				}
			]
		},
		{
			heading: 'Earlier this month',
			items: [
				{
					icon: Home,
					title: 'Apartment rent',
					who: 'Paid by Bruno for 4',
					amount: 120000,
					chip: 'automatic' as const
				},
				{ icon: Plane, title: 'Flights LIS', who: 'Paid by Chloé for 2', amount: 31998 },
				{ icon: ShoppingCart, title: 'Groceries', who: 'Paid by You for 4', amount: 4730 },
				{ icon: Ticket, title: 'Refund: museum', who: 'Paid by Dana for 4', amount: -2400 }
			]
		}
	];
	const balances = [
		{ name: 'You', amount: 15890 },
		{ name: 'Alice', amount: 6480 },
		{ name: 'Bruno', amount: -9810 },
		{ name: 'Chloé', amount: -12560 }
	];
	const maxBalance = Math.max(...balances.map((b) => Math.abs(b.amount)));
</script>

<svelte:head><title>Style guide candidates</title></svelte:head>

<div class="flex flex-col">
	{#each shown as key (key)}
		{#each modes as mode (mode)}
			{@const p = palettes[key]}
			<section
				data-palette={key}
				data-testid="{key}-{mode}"
				class={['bg-background text-foreground', mode === 'dark' && 'dark']}
				style="font-family: {p.ui}"
			>
				<div class="mx-auto max-w-6xl px-4 py-6">
					<p class="mb-4 text-xs font-medium tracking-widest text-muted-foreground uppercase">
						{p.name} · {mode}
					</p>

					<!-- Navbar -->
					<header class="mb-6 flex items-center gap-3 rounded-xl border bg-card px-4 py-2">
						<BananaMark class="size-9 shrink-0" />
						<span class="text-xl font-semibold tracking-tight" style="font-family: {p.display}">
							banana<span class="text-muted-foreground">split</span>
						</span>
						<Button variant="ghost" class="ml-2">Groups</Button>
						<div class="ml-auto flex items-center gap-2">
							<Badge variant="outline" class="hidden gap-1 text-pending sm:inline-flex">
								<CloudOff /> 1 change waiting
							</Badge>
							<Button size="icon" variant="ghost" aria-label="Account">LV</Button>
						</div>
					</header>

					<div class="grid gap-6 lg:grid-cols-[1.3fr_1fr]">
						<!-- Group: expenses -->
						<div class="min-w-0">
							<div class="mb-3 flex items-end justify-between gap-2">
								<div>
									<h1
										class="text-2xl font-semibold tracking-tight"
										style="font-family: {p.display}"
									>
										Lisbon trip
									</h1>
									<p class="text-sm text-muted-foreground">4 people · EUR</p>
								</div>
								<Button><Plus /> Add expense</Button>
							</div>
							<Tabs.Root value="expenses" class="mb-4 overflow-x-auto">
								<Tabs.List>
									<Tabs.Trigger value="expenses">Expenses</Tabs.Trigger>
									<Tabs.Trigger value="balances">Balances</Tabs.Trigger>
									<Tabs.Trigger value="stats">Stats</Tabs.Trigger>
									<Tabs.Trigger value="activity">Activity</Tabs.Trigger>
									<Tabs.Trigger value="information">Information</Tabs.Trigger>
								</Tabs.List>
							</Tabs.Root>
							{#each expenses as group (group.heading)}
								<h2
									class="mt-4 mb-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase"
								>
									{group.heading}
								</h2>
								<ul class="divide-y overflow-hidden rounded-xl border bg-card">
									{#each group.items as item (item.title)}
										<li class="flex min-h-14 items-center gap-3 px-4 py-2.5">
											<span
												class="grid size-9 shrink-0 place-items-center rounded-full bg-accent text-accent-foreground"
											>
												<item.icon class="size-4.5" strokeWidth={1.75} />
											</span>
											<div class="min-w-0 flex-1">
												<p class="flex flex-wrap items-center gap-x-2 font-medium">
													{item.title}
													{#if item.chip === 'pending'}
														<Badge variant="outline" class="text-pending">Not synced</Badge>
													{:else if item.chip === 'automatic'}
														<Badge variant="outline" class="text-automatic">
															<Repeat /> Monthly
														</Badge>
													{/if}
												</p>
												<p class="truncate text-sm text-muted-foreground">{item.who}</p>
											</div>
											<Money amount={item.amount} currency={eur} bold />
										</li>
									{/each}
								</ul>
							{/each}
						</div>

						<div class="flex min-w-0 flex-col gap-6">
							<!-- Balances -->
							<div class="rounded-xl border bg-card p-4">
								<h2 class="mb-3 font-semibold" style="font-family: {p.display}">Balances</h2>
								<ul class="flex flex-col gap-2">
									{#each balances as b (b.name)}
										{@const width = (Math.abs(b.amount) / maxBalance) * 100}
										<li class="grid grid-cols-2 items-center gap-2 text-sm">
											<div class="flex items-center justify-end gap-2">
												{#if b.amount < 0}
													<Money amount={b.amount} currency={eur} colored />
													<span class="h-6 rounded-l-md bg-negative/20" style="width: {width}%"
													></span>
												{:else}
													<span class="truncate font-medium">{b.name}</span>
												{/if}
											</div>
											<div class="flex items-center gap-2">
												{#if b.amount >= 0}
													<span class="h-6 rounded-r-md bg-positive/20" style="width: {width}%"
													></span>
													<Money amount={b.amount} currency={eur} colored />
												{:else}
													<span class="truncate font-medium">{b.name}</span>
												{/if}
											</div>
										</li>
									{/each}
								</ul>
							</div>

							<!-- Landing hero -->
							<div class="rounded-xl border bg-muted p-6">
								<BananaMark class="mb-3 size-14" />
								<p
									class="text-3xl leading-tight font-semibold tracking-tight"
									style="font-family: {p.display}"
								>
									Split the bill,<br />not the friendship.
								</p>
								<p class="mt-2 text-muted-foreground">
									Shared expenses for trips, flats and everything in between. Works offline.
								</p>
								<div class="mt-4 flex flex-wrap gap-2">
									<Button size="lg">Create a group <ArrowRight /></Button>
									<Button size="lg" variant="outline">Sign in</Button>
								</div>
							</div>

							<!-- Controls -->
							<div class="flex flex-col gap-3 rounded-xl border bg-card p-4">
								<div class="flex flex-wrap gap-2">
									<Button>Primary</Button>
									<Button variant="secondary">Secondary</Button>
									<Button variant="outline">Outline</Button>
									<Button variant="ghost">Ghost</Button>
									<Button variant="destructive">Delete</Button>
								</div>
								<div class="grid gap-1.5">
									<Label for="amount-{key}-{mode}">Amount</Label>
									<Input id="amount-{key}-{mode}" value="86.40" />
								</div>
								<div class="flex flex-wrap items-center gap-2 text-sm">
									<Switch checked id="sw-{key}-{mode}" />
									<Label for="sw-{key}-{mode}">Split evenly</Label>
									<Badge>Active</Badge>
									<Badge variant="secondary">Paused</Badge>
									<Badge variant="outline" class="text-warning">Ends soon</Badge>
									<Badge variant="destructive">Ended</Badge>
								</div>
								<div class="flex gap-1">
									{#each [1, 2, 3, 4, 5] as i (i)}
										<span class="h-6 flex-1 rounded" style="background: var(--chart-{i})"></span>
									{/each}
								</div>
							</div>
						</div>
					</div>
				</div>
			</section>
		{/each}
	{/each}
</div>
