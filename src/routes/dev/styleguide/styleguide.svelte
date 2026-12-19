<script lang="ts">
	import { page } from '$app/state';
	import {
		Car,
		Home,
		Inbox,
		Info,
		Plane,
		Plus,
		Search,
		ShoppingCart,
		Trash2,
		Utensils
	} from '@lucide/svelte';
	import BananaMark from '#lib/components/app/banana-mark.svelte';
	import CategoryIcon from '#lib/components/app/category-icon.svelte';
	import InfoHint from '#lib/components/app/info-hint.svelte';
	import ChoiceChips from '#lib/components/app/choice-chips.svelte';
	import ConfirmDialog from '#lib/components/app/confirm-dialog.svelte';
	import EmptyState from '#lib/components/app/empty-state.svelte';
	import FormField from '#lib/components/app/form-field.svelte';
	import InlineError from '#lib/components/app/inline-error.svelte';
	import LightSwitch from '#lib/components/app/light-switch.svelte';
	import ListRow from '#lib/components/app/list-row.svelte';
	import Logo from '#lib/components/app/logo.svelte';
	import Money from '#lib/components/app/money.svelte';
	import PageHeader from '#lib/components/app/page-header.svelte';
	import SectionCard from '#lib/components/app/section-card.svelte';
	import Shimmer from '#lib/components/app/shimmer.svelte';
	import StatTile from '#lib/components/app/stat-tile.svelte';
	import StatusChip from '#lib/components/app/status-chip.svelte';
	import SyncSheet from '#lib/components/app/sync-sheet.svelte';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Calendar } from '#lib/components/ui/calendar/index.js';
	import { Checkbox } from '#lib/components/ui/checkbox/index.js';
	import * as Collapsible from '#lib/components/ui/collapsible/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import * as InputGroup from '#lib/components/ui/input-group/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import * as Popover from '#lib/components/ui/popover/index.js';
	import { Progress } from '#lib/components/ui/progress/index.js';
	import * as RadioGroup from '#lib/components/ui/radio-group/index.js';
	import * as Select from '#lib/components/ui/select/index.js';
	import * as Sheet from '#lib/components/ui/sheet/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import { Spinner } from '#lib/components/ui/spinner/index.js';
	import { Switch } from '#lib/components/ui/switch/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import * as Tabs from '#lib/components/ui/tabs/index.js';
	import { Textarea } from '#lib/components/ui/textarea/index.js';
	import * as Tooltip from '#lib/components/ui/tooltip/index.js';
	import ExpenseForm from '#lib/components/expenses/expense-form.svelte';
	import { getCurrency } from '#lib/currency.js';
	import type { CategoryRow } from '#lib/db/types.js';
	import { newDraft } from '#lib/groups/expense-draft.js';
	import type { PendingChange } from '#lib/pending-changes.svelte.js';
	import { toast } from 'svelte-sonner';

	let syncSheet = $state<'waiting' | 'offline' | 'reauth' | null>(null);
	const sampleNow = Date.now();
	const samplePending: PendingChange[] = [
		{
			id: '5',
			label: 'Added Ferry tickets',
			group: 'Lisbon trip',
			state: 'pending',
			rateSource: 'manual',
			rateOffer: {
				base: 'CHF',
				quote: 'EUR',
				rate: 1.0634,
				current: 1.05,
				before: 10500,
				after: 10634,
				currency: 'EUR',
				scaledShares: false
			},
			createdAt: 0
		},
		{
			id: '1',
			label: 'Added Dinner at Taberna',
			group: 'Lisbon trip',
			state: 'pending',
			createdAt: 0
		},
		{ id: '2', label: 'Edited Fuel', group: 'Lisbon trip', state: 'pending', createdAt: 0 },
		{
			id: '3',
			label: 'Deleted Groceries',
			group: 'Lisbon trip',
			state: 'conflict',
			error: 'Someone changed this expense first.',
			createdAt: 0
		},
		{
			id: '4',
			label: 'Added Taxi',
			group: 'Lisbon trip',
			groupId: 'g',
			expenseId: 'e',
			state: 'failed',
			failure: 'invalid',
			error: 'The server did not accept it (category: invalid).',
			createdAt: 0
		}
	];

	const mode = $derived(page.url.searchParams.get('mode'));
	const modes = $derived(mode === 'light' || mode === 'dark' ? [mode] : ['light', 'dark']);
	const eur = getCurrency('EUR');

	const colors = [
		['background', 'foreground'],
		['card', 'card-foreground'],
		['popover', 'popover-foreground'],
		['primary', 'primary-foreground'],
		['secondary', 'secondary-foreground'],
		['muted', 'muted-foreground'],
		['accent', 'accent-foreground'],
		['destructive', 'destructive-foreground']
	];
	/** Non-text tokens (borders, focus ring, overlay): shown as swatches with the label beside. */
	const surfaces = ['border', 'input', 'ring', 'overlay'];
	const semantic = ['positive', 'negative', 'warning', 'success', 'pending', 'automatic', 'link'];
	const charts = [1, 2, 3, 4, 5];
	const sizes = [
		['text-xs', '12px · captions, chips'],
		['text-sm', '14px · secondary text, controls'],
		['text-base', '16px · body, inputs (no iOS zoom)'],
		['text-lg', '18px · wordmark'],
		['text-2xl', '24px · page titles'],
		['text-3xl', '30px · stat figures, hero']
	];
	const balances = [
		{ name: 'You', amount: 15890 },
		{ name: 'Alice', amount: 6480 },
		{ name: 'Bruno', amount: -9810 },
		{ name: 'Chloé', amount: -12560 }
	];
	const maxBalance = Math.max(...balances.map((b) => Math.abs(b.amount)));

	const formPeople = [
		{ id: 'alice0000000001', name: 'Alice' },
		{ id: 'bruno0000000002', name: 'Bruno' },
		{ id: 'chloe0000000003', name: 'Chloé' }
	];
	const formCategories: CategoryRow[] = [
		['food-and-drink', 'dining-out', 'Food and Drink', 'Dining Out'],
		['food-and-drink', 'groceries', 'Food and Drink', 'Groceries'],
		['transportation', 'taxi', 'Transportation', 'Taxi']
	].map(([group, name, grouping, label], i) => ({
		id: `cat${i}0000000000`,
		key: `${group}.${name}`,
		grouping,
		name: label,
		sort_order: i,
		spliit_id: i
	}));
	const formHistory = [
		'cat00000000000',
		'cat10000000000',
		'cat10000000000',
		'cat20000000000',
		'cat10000000000'
	].map((category, i) => ({
		title: 'Sample',
		category,
		is_reimbursement: false,
		expense_date: `2026-12-0${i + 1}`
	}));
	const formDraft = newDraft({
		participants: formPeople,
		activeParticipantId: formPeople[0].id,
		today: '2026-12-13',
		context: { currency: eur }
	});

	let confirmOpen = $state(false);
	let fruit = $state('banana');
	let chip = $state('year');
</script>

<Tooltip.Provider>
	<main>
		<div class="flex justify-end gap-2 border-b bg-background p-2">
			<span class="self-center text-sm text-muted-foreground">Page theme (portals use it):</span>
			<LightSwitch />
		</div>
		{#each modes as m (m)}
			<section
				data-testid="styleguide-{m}"
				class={['bg-background px-4 py-8 text-foreground', m === 'dark' && 'dark']}
			>
				<div class="mx-auto flex max-w-5xl flex-col gap-10">
					<header class="flex items-center gap-3">
						<Logo />
						<span class="ml-auto text-xs tracking-widest text-muted-foreground uppercase">
							Style guide · {m}
						</span>
					</header>

					<!-- Identity -->
					<div class="grid gap-4 sm:grid-cols-[auto_1fr] sm:items-center">
						<div class="flex items-end gap-4">
							<BananaMark class="size-24" />
							<BananaMark class="size-12" />
							<BananaMark class="size-6" />
						</div>
						<p class="text-muted-foreground">
							Two bananas make the S of a dollar sign, with its bars behind them. The colours are
							tokens. Outfit for everything, radius 1rem.
						</p>
					</div>

					<!-- Tokens -->
					<div>
						<h2 class="mb-3 text-lg font-semibold">Colour tokens</h2>
						<div class="grid grid-cols-2 gap-2 sm:grid-cols-4">
							{#each colors as [bg, fg] (bg)}
								<div
									class="flex h-16 flex-col justify-end rounded-lg border p-2 text-xs"
									style="background: var(--{bg}); color: var(--{fg})"
								>
									<span class="font-medium">{bg}</span>
									<span>on it: {fg}</span>
								</div>
							{/each}
						</div>
						<div class="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
							{#each surfaces as name (name)}
								<div class="flex items-center gap-2 text-sm">
									<span class="size-8 rounded-lg border" style="background: var(--{name})"></span>
									{name}
								</div>
							{/each}
						</div>
						<div class="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
							{#each semantic as name (name)}
								<div class="rounded-lg border bg-card p-2 text-sm">
									<span class="font-medium" style="color: var(--{name})">{name}</span>
									<span class="block text-xs text-muted-foreground">text on card/background</span>
								</div>
							{/each}
						</div>
						<div class="mt-2 flex gap-1">
							{#each charts as i (i)}
								<div class="flex flex-1 flex-col gap-1 text-xs">
									<span class="h-10 rounded-md" style="background: var(--chart-{i})"
									></span>chart-{i}
								</div>
							{/each}
						</div>
					</div>

					<!-- Type -->
					<div>
						<h2 class="mb-3 text-lg font-semibold">Type scale</h2>
						<div class="flex flex-col gap-1">
							{#each sizes as [cls, note] (cls)}
								<p class="flex items-baseline gap-3">
									<span class={cls}>Split the bill</span>
									<span class="text-xs text-muted-foreground">{cls} · {note}</span>
								</p>
							{/each}
							<p class="mt-2 text-sm">
								Money is always <code>tabular-nums</code>:
								<Money amount={111111} currency={eur} /> /
								<Money amount={888888} currency={eur} />. Balances show a sign as well as colour:
								<Money amount={1250} currency={eur} colored />,
								<Money amount={-1250} currency={eur} colored />,
								<Money amount={0} currency={eur} colored />.
							</p>
						</div>
					</div>

					<!-- Buttons -->
					<div>
						<h2 class="mb-3 text-lg font-semibold">Buttons</h2>
						{#each ['default', 'secondary', 'outline', 'ghost', 'destructive', 'link'] as const as variant (variant)}
							<div class="mb-2 flex flex-wrap items-center gap-2">
								<span class="w-24 text-xs text-muted-foreground">{variant}</span>
								<Button {variant} size="sm">Small</Button>
								<Button {variant}>Default</Button>
								<Button {variant} size="lg"><Plus /> Large</Button>
								<Button {variant} size="icon" aria-label="Add"><Plus /></Button>
								<Button {variant} disabled>Disabled</Button>
								<Button {variant} class="border-ring ring-3 ring-ring/50">Focus</Button>
							</div>
						{/each}
					</div>

					<!-- Forms -->
					<div class="grid gap-6 md:grid-cols-2">
						<div class="flex flex-col gap-4">
							<h2 class="text-lg font-semibold">Form controls</h2>
							<FormField id="title-{m}" label="Title" description="What was it for?">
								{#snippet children({ id, describedBy })}
									<Input {id} aria-describedby={describedBy} placeholder="Dinner at Taberna" />
								{/snippet}
							</FormField>
							<FormField id="amount-{m}" label="Amount" error="Enter an amount, like 12.50">
								{#snippet children({ id, invalid, describedBy })}
									<Input
										{id}
										aria-invalid={invalid}
										aria-describedby={describedBy}
										value="12,5,0"
									/>
								{/snippet}
							</FormField>
							<div class="grid gap-1.5">
								<Label for="disabled-{m}">Disabled</Label>
								<Input id="disabled-{m}" disabled value="Locked" />
							</div>
							<InputGroup.Root>
								<InputGroup.Addon><Search /></InputGroup.Addon>
								<InputGroup.Input placeholder="Search expenses" />
							</InputGroup.Root>
							<Textarea placeholder="Notes" />
							<Select.Root type="single" bind:value={fruit}>
								<Select.Trigger class="w-48" aria-label="Fruit">{fruit}</Select.Trigger>
								<Select.Content>
									<Select.Item value="banana">banana</Select.Item>
									<Select.Item value="lemon">lemon</Select.Item>
									<Select.Item value="plum">plum</Select.Item>
								</Select.Content>
							</Select.Root>
							<div class="flex flex-wrap items-center gap-4 text-sm">
								<span class="flex items-center gap-2">
									<Checkbox id="cb-{m}" checked /><Label for="cb-{m}">Checked</Label>
								</span>
								<span class="flex items-center gap-2">
									<Checkbox id="cb2-{m}" /><Label for="cb2-{m}">Unchecked</Label>
								</span>
								<span class="flex items-center gap-2">
									<Switch id="sw-{m}" checked /><Label for="sw-{m}">Split evenly</Label>
								</span>
								<span class="flex items-center gap-2">
									<Switch id="sw2-{m}" disabled /><Label for="sw2-{m}">Disabled</Label>
								</span>
							</div>
							<RadioGroup.Root value="evenly" class="flex gap-4">
								<span class="flex items-center gap-2">
									<RadioGroup.Item value="evenly" id="r1-{m}" /><Label for="r1-{m}">Evenly</Label>
								</span>
								<span class="flex items-center gap-2">
									<RadioGroup.Item value="shares" id="r2-{m}" /><Label for="r2-{m}">
										By shares
									</Label>
								</span>
							</RadioGroup.Root>
							<InlineError message="Could not save the expense. Check your connection and retry." />
						</div>
						<div class="flex flex-col gap-4">
							<h2 class="text-lg font-semibold">Calendar</h2>
							<Calendar type="single" class="w-fit rounded-xl border" />
						</div>
					</div>

					<!-- Chips and feedback -->
					<div class="flex flex-col gap-3">
						<h2 class="text-lg font-semibold">Chips, alerts, progress</h2>
						<div class="flex flex-wrap gap-2">
							<StatusChip status="active" />
							<StatusChip status="paused" />
							<StatusChip status="ended" />
							<StatusChip status="pending" />
							<StatusChip status="automatic" label="Monthly" />
							<Badge>Badge</Badge>
							<Badge variant="secondary">Secondary</Badge>
							<Badge variant="outline">Outline</Badge>
							<Badge variant="destructive">Destructive</Badge>
						</div>
						<Alert.Root>
							<Inbox />
							<Alert.Title>Invite link copied</Alert.Title>
							<Alert.Description>Anyone with the link can join this group.</Alert.Description>
						</Alert.Root>
						<Alert.Root variant="destructive">
							<Alert.Title>This group is scheduled for deletion</Alert.Title>
							<Alert.Description>It will be deleted in 7 days unless restored.</Alert.Description>
						</Alert.Root>
						<div class="flex items-center gap-3">
							<Progress value={62} class="flex-1" aria-label="Budget used" />
							<Spinner />
							<Skeleton class="h-6 w-24" />
						</div>
					</div>

					<!-- Patterns -->
					<div>
						<h2 class="mb-3 text-lg font-semibold">Patterns</h2>
						<PageHeader title="Lisbon trip" description="4 people · EUR" back="/groups">
							{#snippet actions()}
								<Button><Plus /> Add expense</Button>
							{/snippet}
						</PageHeader>
						<Tabs.Root value="expenses" class="mb-4 overflow-x-auto">
							<Tabs.List>
								<Tabs.Trigger value="expenses">Expenses</Tabs.Trigger>
								<Tabs.Trigger value="balances">Balances</Tabs.Trigger>
								<Tabs.Trigger value="stats">Stats</Tabs.Trigger>
								<Tabs.Trigger value="activity">Activity</Tabs.Trigger>
								<Tabs.Trigger value="information">Information</Tabs.Trigger>
								<Tabs.Trigger value="settings">Settings</Tabs.Trigger>
							</Tabs.List>
						</Tabs.Root>
						<div class="grid gap-6 lg:grid-cols-[1.3fr_1fr]">
							<div>
								<SectionCard title="This week" flush>
									<ul class="divide-y">
										<ListRow title="Dinner at Taberna" subtitle="Paid by Alice for 4" href="#row">
											{#snippet leading()}<CategoryIcon icon={Utensils} />{/snippet}
											{#snippet trailing()}<Money amount={8640} currency={eur} bold />{/snippet}
										</ListRow>
										<ListRow title="Fuel" subtitle="Paid by You for 3">
											{#snippet leading()}<CategoryIcon icon={Car} />{/snippet}
											{#snippet chips()}<StatusChip status="pending" />{/snippet}
											{#snippet trailing()}<Money amount={6215} currency={eur} bold />{/snippet}
										</ListRow>
										<ListRow title="Apartment rent" subtitle="Paid by Bruno for 4">
											{#snippet leading()}<CategoryIcon icon={Home} />{/snippet}
											{#snippet chips()}<StatusChip status="automatic" label="Monthly" />{/snippet}
											{#snippet trailing()}<Money amount={120000} currency={eur} bold />{/snippet}
										</ListRow>
										<ListRow title="Flights LIS" subtitle="Paid by Chloé for 2">
											{#snippet leading()}<CategoryIcon icon={Plane} />{/snippet}
											{#snippet trailing()}<Money amount={31998} currency={eur} bold />{/snippet}
										</ListRow>
										<ListRow title="Groceries" subtitle="Paid by You for 4">
											{#snippet leading()}<CategoryIcon icon={ShoppingCart} />{/snippet}
											{#snippet trailing()}<Money amount={4730} currency={eur} bold />{/snippet}
										</ListRow>
									</ul>
								</SectionCard>
								<div class="mt-4"><Shimmer rows={2} /></div>
							</div>
							<div class="flex flex-col gap-4">
								<SectionCard title="Balances" description="Who owes whom, after all expenses.">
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
								</SectionCard>
								<div class="grid grid-cols-2 gap-3">
									<StatTile label="Group spending" hint="All time">
										{#snippet value()}<Money amount={170583} currency={eur} />{/snippet}
									</StatTile>
									<StatTile label="Your share">
										{#snippet value()}<Money amount={42646} currency={eur} />{/snippet}
									</StatTile>
								</div>
								<SectionCard>
									<EmptyState
										title="No expenses yet"
										description="Add the first one and it shows up here."
										icon={Inbox}
									>
										<Button><Plus /> Add expense</Button>
									</EmptyState>
								</SectionCard>
							</div>
						</div>
					</div>

					<!-- Surfaces -->
					<div class="grid gap-4 md:grid-cols-2">
						<div class="flex flex-col gap-4" data-testid="boxes">
							<ChoiceChips
								label="Period"
								choices={[
									{ value: 'year', label: 'This year' },
									{ value: 'month', label: 'This month' },
									{ value: 'all', label: 'All time', count: 42 }
								]}
								value={chip}
								onchange={(next) => (chip = next)}
							/>
							<SectionCard title="Section" description="A titled block, content padded.">
								<div class="flex items-center gap-2 text-sm">
									Info hint
									<InfoHint label="About this" text="A short note that opens on hover or tap." />
									<Tooltip.Root>
										<Tooltip.Trigger>
											{#snippet child({ props })}
												<Button {...props} variant="outline" size="sm">Tooltip</Button>
											{/snippet}
										</Tooltip.Trigger>
										<Tooltip.Content>Helpful hint</Tooltip.Content>
									</Tooltip.Root>
								</div>
							</SectionCard>
							<SectionCard title="Collapsible (2)" collapsible flush>
								<ul class="divide-y">
									<ListRow title="Old trip" subtitle="Archived" />
									<ListRow title="Flat 2024" subtitle="Archived" />
								</ul>
							</SectionCard>
							<SectionCard compact>
								<p class="flex items-center gap-2 text-muted-foreground">
									<Info class="size-4 shrink-0" aria-hidden="true" /> Compact: a one-line notice
								</p>
							</SectionCard>
							<SectionCard compact tone="warning">
								<p class="flex items-center gap-2">
									<Trash2 class="size-4 shrink-0" aria-hidden="true" /> Warning tone: this was deleted
								</p>
							</SectionCard>
						</div>
						<Table.Root>
							<Table.Header>
								<Table.Row>
									<Table.Head>Participant</Table.Head>
									<Table.Head class="text-right">Paid</Table.Head>
								</Table.Row>
							</Table.Header>
							<Table.Body>
								{#each balances as b (b.name)}
									<Table.Row>
										<Table.Cell>{b.name}</Table.Cell>
										<Table.Cell class="text-right">
											<Money amount={Math.abs(b.amount)} currency={eur} />
										</Table.Cell>
									</Table.Row>
								{/each}
							</Table.Body>
						</Table.Root>
					</div>

					<!-- Overlays -->
					<div class="flex flex-wrap gap-2">
						<Dialog.Root>
							<Dialog.Trigger>
								{#snippet child({ props })}<Button {...props} variant="outline">
										Dialog
									</Button>{/snippet}
							</Dialog.Trigger>
							<Dialog.Content>
								<Dialog.Header>
									<Dialog.Title>Edit participant</Dialog.Title>
									<Dialog.Description>Changes apply to every expense.</Dialog.Description>
								</Dialog.Header>
								<Input value="Alice" />
							</Dialog.Content>
						</Dialog.Root>
						<Sheet.Root>
							<Sheet.Trigger>
								{#snippet child({ props })}<Button {...props} variant="outline">
										Sheet
									</Button>{/snippet}
							</Sheet.Trigger>
							<Sheet.Content>
								<Sheet.Header>
									<Sheet.Title>Filters</Sheet.Title>
									<Sheet.Description>Narrow the expense list.</Sheet.Description>
								</Sheet.Header>
							</Sheet.Content>
						</Sheet.Root>
						<Popover.Root>
							<Popover.Trigger>
								{#snippet child({ props })}<Button {...props} variant="outline">
										Popover
									</Button>{/snippet}
							</Popover.Trigger>
							<Popover.Content>Share the invite link with your group.</Popover.Content>
						</Popover.Root>
						<DropdownMenu.Root>
							<DropdownMenu.Trigger>
								{#snippet child({ props })}<Button {...props} variant="outline">
										Menu
									</Button>{/snippet}
							</DropdownMenu.Trigger>
							<DropdownMenu.Content>
								<DropdownMenu.Item>Edit</DropdownMenu.Item>
								<DropdownMenu.Item>Duplicate</DropdownMenu.Item>
								<DropdownMenu.Separator />
								<DropdownMenu.Item variant="destructive">Delete</DropdownMenu.Item>
							</DropdownMenu.Content>
						</DropdownMenu.Root>
						<Button variant="destructive" onclick={() => (confirmOpen = true)}>
							Delete group…
						</Button>
						<Button variant="outline" onclick={() => toast('Expense saved.')}>Toast</Button>
						<Button variant="outline" onclick={() => toast.info('Your session has expired.')}>
							Info toast
						</Button>
						<Button variant="outline" onclick={() => toast.success('Settled up with Alice.')}>
							Success toast
						</Button>
						<Button variant="outline" onclick={() => toast.warning('Rates are 3 days old.')}>
							Warning toast
						</Button>
						<Button variant="outline" onclick={() => toast.error("Couldn't reach the server.")}>
							Error toast
						</Button>
						<Button variant="outline" onclick={() => (syncSheet = 'waiting')}>Sync sheet</Button>
						<Button variant="outline" onclick={() => (syncSheet = 'offline')}>
							Sync sheet, offline
						</Button>
						<Button variant="outline" onclick={() => (syncSheet = 'reauth')}>
							Sync sheet, sign in
						</Button>
						<SyncSheet
							bind:open={() => syncSheet !== null, (open) => !open && (syncSheet = null)}
							online={syncSheet !== 'offline'}
							syncing={false}
							lastSyncedAt={sampleNow - 4 * 60_000}
							now={sampleNow}
							items={samplePending}
							needsReauth={syncSheet === 'reauth'}
							onSyncNow={() => {}}
							onSignIn={() => (syncSheet = null)}
							onRetry={() => {}}
							onDiscard={() => {}}
							onResolve={() => {}}
							onAnswerRate={() => {}}
						/>
						<ConfirmDialog
							bind:open={confirmOpen}
							title="Delete this group?"
							description="All expenses and balances are removed for everyone. This cannot be undone."
							onConfirm={() => new Promise((resolve) => setTimeout(resolve, 600))}
						/>
						<Collapsible.Root class="w-full">
							<Collapsible.Trigger>
								{#snippet child({ props })}<Button {...props} variant="ghost">
										Show details
									</Button>{/snippet}
							</Collapsible.Trigger>
							<Collapsible.Content class="px-3 text-sm text-muted-foreground">
								Collapsible content.
							</Collapsible.Content>
						</Collapsible.Root>
					</div>
				</div>
			</section>
		{/each}

		<section class="bg-background px-4 pb-16 text-foreground">
			<div class="mx-auto max-w-4xl">
				<h2 class="mb-1 text-lg font-semibold">Expense form</h2>
				<p class="mb-4 text-sm text-muted-foreground">
					The real form with sample people, in the page theme above (the field ids are unique, so it
					appears once). Press Add expense with the fields empty to see the errors, switch the split
					mode to see the share fields, open Category to see the frequently used ones from sample
					history, tick "Spent in another currency" for the rate block and open Advanced for the
					repeat setting.
				</p>
				<ExpenseForm
					initial={formDraft}
					expenseId="sampleexpense01"
					groupId="samplegroup0001"
					currency={eur}
					participants={formPeople}
					categories={formCategories}
					history={formHistory}
					submitLabel="Add expense"
					cancelHref="#styleguide"
					onsubmit={async () => {
						toast.success('Sample form: nothing is saved here');
					}}
				/>
			</div>
		</section>
	</main>
</Tooltip.Provider>
