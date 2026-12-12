/// <reference types="node" />

// Fills a running Bananasplit with demo users, groups and expenses, all through the real routes so
// every rule and activity entry applies. Safe to run again: expenses go through the keyed create
// (`externalSource: 'seed'`), so a second run adds nothing. `--reset` removes the demo data only.
// Usage: see CLAUDE.md ("npm run seed").

type Json = Record<string, unknown>;

export const DEMO_PASSWORD = 'demo-password-123';
export const DEMO_USERS = [
	{ key: 'alice', name: 'Alice', email: 'alice@example.com' },
	{ key: 'bob', name: 'Bob', email: 'bob@example.com' },
	{ key: 'carol', name: 'Carol', email: 'carol@example.com' }
] as const;
type UserKey = (typeof DEMO_USERS)[number]['key'];

const SOURCE = 'seed';
const DELETION_GRACE_DAYS = 7;

export type SeedOptions = {
	url: string;
	superuser: { email: string; password: string };
	large?: boolean;
	log?: (line: string) => void;
};

export type SeedSummary = { users: number; groups: number; created: number; existing: number };
export type ResetSummary = { users: number; groups: number };

class HttpError extends Error {
	readonly status: number;

	constructor(status: number, message: string) {
		super(message);
		this.status = status;
	}
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function call<T>(
	base: string,
	path: string,
	init: { method?: string; token?: string; body?: Json } = {}
): Promise<T> {
	const method = init.method ?? 'GET';
	for (let attempt = 1; ; attempt++) {
		const response = await fetch(`${base}${path}`, {
			method,
			headers: {
				'content-type': 'application/json',
				...(init.token ? { authorization: init.token } : {})
			},
			body: init.body ? JSON.stringify(init.body) : undefined
		});
		if (response.status === 429 && attempt < 8) {
			const wait = Number(response.headers.get('retry-after')) || attempt;
			await sleep(wait * 1000);
			continue;
		}
		const text = await response.text();
		if (!response.ok)
			throw new HttpError(response.status, `${method} ${path} -> ${response.status}: ${text}`);
		return (text ? JSON.parse(text) : null) as T;
	}
}

function mulberry32(seed: number) {
	let a = seed;
	return () => {
		a = (a + 0x6d2b79f5) | 0;
		let t = Math.imul(a ^ (a >>> 15), 1 | a);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

const decimal = (minor: number) => {
	const abs = Math.abs(minor);
	const text = `${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
	return minor < 0 ? `-${text}` : text;
};

function daysAgo(days: number): string {
	const date = new Date();
	date.setDate(date.getDate() - days);
	const pad = (n: number) => String(n).padStart(2, '0');
	return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

type Person = { name: string; user?: UserKey };
type Rule = 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';

type Spec = {
	key: string;
	title: string;
	amount: number;
	daysAgo: number;
	paidBy: string;
	split: Json;
	category?: string;
	notes?: string;
	reimbursement?: boolean;
	original?: { amount: number; currency: string; rate: number };
	recurrence?: Rule;
	state?: 'paused' | 'ended';
};

type GroupSpec = {
	key: string;
	name: string;
	information?: string;
	owner: UserKey;
	currency: { symbol: string; code: string };
	people: Person[];
	expenses: Spec[];
	scheduleDeletion?: boolean;
};

const even = (...participants: string[]): Json => ({ mode: 'EVENLY', participants });
const shares = (value: Record<string, number | string>): Json => ({
	mode: 'BY_SHARES',
	shares: value
});
const percent = (percentages: Record<string, string>): Json => ({
	mode: 'BY_PERCENTAGE',
	percentages
});
const exact = (amounts: Record<string, number>): Json => ({
	mode: 'BY_AMOUNT',
	amounts: Object.fromEntries(
		Object.entries(amounts).map(([name, minor]) => [name, decimal(minor)])
	)
});

function filler(
	seed: number,
	prefix: string,
	people: string[],
	count: number,
	options: { titles: string[]; min: number; max: number; span: number; category?: string }
): Spec[] {
	const random = mulberry32(seed);
	const pick = <T>(items: T[]) => items[Math.floor(random() * items.length)];
	return Array.from({ length: count }, (_, i) => {
		const size = 2 + Math.floor(random() * Math.max(1, people.length - 1));
		const chosen = [...people].sort(() => random() - 0.5).slice(0, Math.min(size, people.length));
		return {
			key: `${prefix}-${i}`,
			title: `${pick(options.titles)} ${i + 1}`,
			amount: options.min + Math.floor(random() * (options.max - options.min)),
			daysAgo: 1 + Math.floor(random() * options.span),
			paidBy: pick(people),
			split: even(...chosen),
			category: options.category
		};
	});
}

const GUESTS = [
	'Dave',
	'Eve',
	'Frank',
	'Grace',
	'Heidi',
	'Ivan',
	'Judy',
	'Mallory',
	'Niaj',
	'Olivia',
	'Peggy',
	'Rupert',
	'Sybil',
	'Trent',
	'Victor',
	'Wendy',
	'Yara'
];

function groups(large: boolean): GroupSpec[] {
	const lisbon = ['Alice', 'Bob'];
	const flat = ['Alice', 'Bob', 'Carol'];
	const ski = ['Alice', 'Bob', 'Carol', 'Dave', 'Eve', 'Frank', 'Grace'];
	const office = ['Alice', 'Bob', 'Carol', ...GUESTS];

	const result: GroupSpec[] = [
		{
			key: 'lisbon',
			name: 'Weekend in Lisbon',
			information: 'Two people, one long weekend, everything split the awkward ways.',
			owner: 'alice',
			currency: { symbol: '€', code: 'EUR' },
			people: [
				{ name: 'Alice', user: 'alice' },
				{ name: 'Bob', user: 'bob' }
			],
			expenses: [
				{
					key: 'flights',
					title: 'Flights',
					amount: 21837,
					daysAgo: 40,
					paidBy: 'Alice',
					split: even(...lisbon),
					category: 'transportation.plane'
				},
				{
					key: 'hotel',
					title: 'Hotel, three nights',
					amount: 31240,
					daysAgo: 38,
					paidBy: 'Bob',
					split: even(...lisbon),
					category: 'transportation.hotel',
					notes: 'Booked through the hotel site, breakfast not included.'
				},
				{
					key: 'taxi',
					title: 'Taxi from the airport',
					amount: 1890,
					daysAgo: 38,
					paidBy: 'Alice',
					split: even(...lisbon),
					category: 'transportation.taxi'
				},
				{
					key: 'dinner',
					title: 'Dinner at the harbour',
					amount: 4735,
					daysAgo: 37,
					paidBy: 'Bob',
					split: shares({ Alice: 1, Bob: 2 }),
					category: 'food-and-drink.dining-out',
					notes: 'Bob had the big fish.'
				},
				{
					key: 'wine',
					title: 'Wine tasting',
					amount: 6000,
					daysAgo: 37,
					paidBy: 'Alice',
					split: percent({ Alice: '70', Bob: '30' }),
					category: 'food-and-drink.liquor'
				},
				{
					key: 'museum',
					title: 'Museum tickets',
					amount: 2450,
					daysAgo: 36,
					paidBy: 'Bob',
					split: exact({ Alice: 1200, Bob: 1250 }),
					category: 'entertainment.entertainment'
				},
				{
					key: 'rounding',
					title: 'Round trip rounding test',
					amount: 10001,
					daysAgo: 36,
					paidBy: 'Alice',
					split: even(...lisbon)
				},
				{
					key: 'coffee',
					title: 'One cent coffee',
					amount: 1,
					daysAgo: 35,
					paidBy: 'Bob',
					split: even(...lisbon),
					category: 'food-and-drink.food-and-drink'
				},
				{
					key: 'settle',
					title: 'Paying Alice back',
					amount: 15000,
					daysAgo: 30,
					paidBy: 'Bob',
					split: even('Alice'),
					reimbursement: true,
					category: 'uncategorized.payment'
				},
				...filler(11, 'lisbon', lisbon, 6, {
					titles: ['Pastéis de nata', 'Tram ticket', 'Tapas', 'Souvenirs', 'Metro top-up'],
					min: 250,
					max: 3800,
					span: 5
				}).map((spec) => ({ ...spec, daysAgo: spec.daysAgo + 35 }))
			]
		},
		{
			key: 'flat',
			name: 'Flat 4B',
			information: 'Shared flat: rent, bills and the weekly shop.',
			owner: 'bob',
			currency: { symbol: '€', code: 'EUR' },
			people: [
				{ name: 'Alice', user: 'alice' },
				{ name: 'Bob', user: 'bob' },
				{ name: 'Carol', user: 'carol' }
			],
			expenses: [
				{
					key: 'rent',
					title: 'Rent',
					amount: 126000,
					daysAgo: 70,
					paidBy: 'Bob',
					split: even(...flat),
					category: 'home.rent',
					recurrence: 'MONTHLY'
				},
				{
					key: 'internet',
					title: 'Internet',
					amount: 3990,
					daysAgo: 64,
					paidBy: 'Carol',
					split: even(...flat),
					category: 'utilities.tv-phone-internet',
					recurrence: 'MONTHLY',
					state: 'paused'
				},
				{
					key: 'windows',
					title: 'Window cleaner',
					amount: 2500,
					daysAgo: 50,
					paidBy: 'Alice',
					split: even(...flat),
					category: 'home.services',
					recurrence: 'WEEKLY',
					state: 'ended'
				},
				{
					key: 'power',
					title: 'Electricity bill',
					amount: 18733,
					daysAgo: 22,
					paidBy: 'Carol',
					split: shares({ Alice: 1, Bob: 1, Carol: '1.5' }),
					category: 'utilities.electricity'
				},
				{
					key: 'sofa',
					title: 'New sofa',
					amount: 49999,
					daysAgo: 45,
					paidBy: 'Alice',
					split: percent({ Alice: '33.33', Bob: '33.33', Carol: '33.34' }),
					category: 'home.furniture',
					notes: 'Delivered in two parts.'
				},
				{
					key: 'paid-back',
					title: 'Carol pays Bob back',
					amount: 8000,
					daysAgo: 15,
					paidBy: 'Carol',
					split: even('Bob'),
					reimbursement: true,
					category: 'uncategorized.payment'
				},
				...filler(23, 'flat', flat, 9, {
					titles: ['Groceries', 'Cleaning supplies', 'Takeaway', 'Light bulbs', 'Toilet paper'],
					min: 400,
					max: 9500,
					span: 60,
					category: 'food-and-drink.groceries'
				})
			]
		},
		{
			key: 'ski',
			name: 'Ski trip',
			information: 'Seven people in a Swiss chalet. Paid in CHF, tracked in euros.',
			owner: 'carol',
			currency: { symbol: '€', code: 'EUR' },
			people: [
				{ name: 'Alice', user: 'alice' },
				{ name: 'Bob', user: 'bob' },
				{ name: 'Carol', user: 'carol' },
				{ name: 'Dave' },
				{ name: 'Eve' },
				{ name: 'Frank' },
				{ name: 'Grace' }
			],
			expenses: [
				{
					key: 'chalet',
					title: 'Chalet for the week',
					amount: 127344,
					daysAgo: 28,
					paidBy: 'Carol',
					split: even(...ski),
					category: 'transportation.hotel',
					original: { amount: 120000, currency: 'CHF', rate: 1.0612 }
				},
				{
					key: 'passes',
					title: 'Lift passes',
					amount: 62776,
					daysAgo: 27,
					paidBy: 'Bob',
					split: shares({ Alice: 1, Bob: 1, Carol: 1, Dave: 1, Eve: 1, Frank: 1 }),
					category: 'entertainment.sports',
					original: { amount: 59150, currency: 'CHF', rate: 1.0613 },
					notes: 'Grace skis for free.'
				},
				{
					key: 'fondue',
					title: 'Fondue night',
					amount: 16641,
					daysAgo: 26,
					paidBy: 'Eve',
					split: even(...ski),
					category: 'food-and-drink.dining-out',
					original: { amount: 15680, currency: 'CHF', rate: 1.0613 }
				},
				{
					key: 'gear',
					title: 'Gear rental',
					amount: 9055,
					daysAgo: 27,
					paidBy: 'Frank',
					split: shares({ Alice: 2, Dave: 1, Eve: 1, Grace: 1 }),
					category: 'entertainment.sports'
				},
				{
					key: 'groceries',
					title: 'Groceries for the chalet',
					amount: 21412,
					daysAgo: 28,
					paidBy: 'Alice',
					split: even(...ski),
					category: 'food-and-drink.groceries'
				},
				{
					key: 'drive',
					title: 'Petrol and tolls',
					amount: 14290,
					daysAgo: 29,
					paidBy: 'Dave',
					split: even('Dave', 'Alice', 'Bob', 'Carol'),
					category: 'transportation.gas-fuel'
				},
				{
					key: 'back',
					title: 'Eve pays Dave back',
					amount: 6000,
					daysAgo: 20,
					paidBy: 'Eve',
					split: even('Dave'),
					reimbursement: true,
					category: 'uncategorized.payment'
				},
				{
					key: 'refund',
					title: 'Deposit refund',
					amount: -20000,
					daysAgo: 18,
					paidBy: 'Carol',
					split: even(...ski),
					category: 'transportation.hotel',
					notes: 'A negative amount is income.'
				},
				...filler(37, 'ski', ski, 6, {
					titles: ['Hot chocolate', 'Après-ski', 'Snacks', 'Bakery run', 'Taxi'],
					min: 600,
					max: 12000,
					span: 8
				}).map((spec) => ({ ...spec, daysAgo: spec.daysAgo + 22 }))
			]
		},
		{
			key: 'lunch',
			name: 'Office lunch club',
			information: 'Twenty people, a lot of small expenses, nobody keeps score.',
			owner: 'carol',
			currency: { symbol: '$', code: 'USD' },
			people: [
				{ name: 'Alice', user: 'alice' },
				{ name: 'Bob', user: 'bob' },
				{ name: 'Carol', user: 'carol' },
				...GUESTS.map((name) => ({ name }))
			],
			expenses: [
				{
					key: 'pizza',
					title: 'Pizza Friday for everyone',
					amount: 18770,
					daysAgo: 6,
					paidBy: 'Carol',
					split: even(...office),
					category: 'food-and-drink.dining-out',
					recurrence: 'WEEKLY'
				},
				{
					key: 'birthday',
					title: 'Birthday cake and card',
					amount: 4390,
					daysAgo: 12,
					paidBy: 'Heidi',
					split: even(...office),
					category: 'life.gifts'
				},
				...filler(53, 'lunch', office, 13, {
					titles: ['Sushi', 'Burritos', 'Coffee round', 'Bakery', 'Salad bar', 'Ramen'],
					min: 900,
					max: 21000,
					span: 90,
					category: 'food-and-drink.dining-out'
				})
			]
		},
		{
			key: 'holiday',
			name: 'Old holiday (to be deleted)',
			information:
				'Scheduled for deletion: read-only until the grace period ends or it is restored.',
			owner: 'alice',
			currency: { symbol: '€', code: 'EUR' },
			people: [
				{ name: 'Alice', user: 'alice' },
				{ name: 'Bob', user: 'bob' }
			],
			scheduleDeletion: true,
			expenses: [
				{
					key: 'cabin',
					title: 'Cabin',
					amount: 48000,
					daysAgo: 300,
					paidBy: 'Alice',
					split: even('Alice', 'Bob'),
					category: 'transportation.hotel'
				},
				{
					key: 'ferry',
					title: 'Ferry',
					amount: 9650,
					daysAgo: 299,
					paidBy: 'Bob',
					split: even('Alice', 'Bob'),
					category: 'transportation.bus-train'
				},
				{
					key: 'fish',
					title: 'Fresh fish',
					amount: 3175,
					daysAgo: 298,
					paidBy: 'Bob',
					split: even('Alice', 'Bob'),
					category: 'food-and-drink.groceries'
				}
			]
		}
	];

	if (large) {
		const people = [
			'Alice',
			...GUESTS,
			'Zed',
			'Xena',
			'Quinn',
			'Pat',
			'Noor',
			'Milo',
			'Lena',
			'Kai',
			'Jun',
			'Ines',
			'Hugo',
			'Gus'
		];
		result.push({
			key: 'archive',
			name: 'Archive (large)',
			information: 'Years of history for testing long lists and balances.',
			owner: 'alice',
			currency: { symbol: '€', code: 'EUR' },
			people: people.map((name) => ({ name, user: name === 'Alice' ? 'alice' : undefined })),
			expenses: filler(97, 'archive', people, 600, {
				titles: ['Groceries', 'Fuel', 'Dinner', 'Tickets', 'Supplies', 'Rent share', 'Gift'],
				min: 100,
				max: 80000,
				span: 900
			})
		});
	}
	return result;
}

type Account = { key: UserKey; id: string; token: string };

async function adminToken(options: SeedOptions) {
	const auth = await call<{ token: string }>(
		options.url,
		'/api/collections/_superusers/auth-with-password',
		{
			method: 'POST',
			body: { identity: options.superuser.email, password: options.superuser.password }
		}
	);
	return auth.token;
}

const filterOf = (expression: string) => encodeURIComponent(expression);

async function findUser(url: string, admin: string, email: string) {
	const found = await call<{ items: { id: string }[] }>(
		url,
		`/api/collections/users/records?perPage=1&filter=${filterOf(`email = "${email}"`)}`,
		{ token: admin }
	);
	return found.items[0]?.id ?? null;
}

async function ensureUsers(options: SeedOptions, admin: string): Promise<Record<UserKey, Account>> {
	const accounts = {} as Record<UserKey, Account>;
	for (const user of DEMO_USERS) {
		let id = await findUser(options.url, admin, user.email);
		if (!id) {
			const created = await call<{ id: string }>(options.url, '/api/collections/users/records', {
				method: 'POST',
				token: admin,
				body: {
					email: user.email,
					name: user.name,
					password: DEMO_PASSWORD,
					passwordConfirm: DEMO_PASSWORD,
					verified: true
				}
			});
			id = created.id;
		}
		const auth = await call<{ token: string }>(
			options.url,
			'/api/collections/users/auth-with-password',
			{ method: 'POST', body: { identity: user.email, password: DEMO_PASSWORD } }
		).catch((err) => {
			throw new Error(
				`${user.email} exists but does not accept the demo password; run with --reset first. ${err.message}`
			);
		});
		accounts[user.key] = { key: user.key, id, token: auth.token };
	}
	return accounts;
}

type GroupRow = { id: string; invite_key: string; members: string[]; delete_at: string };

async function ensureGroup(
	options: SeedOptions,
	admin: string,
	accounts: Record<UserKey, Account>,
	spec: GroupSpec
) {
	const owner = accounts[spec.owner];
	const existing = await call<{ items: GroupRow[] }>(
		options.url,
		`/api/collections/groups/records?perPage=1&filter=${filterOf(`owner = "${owner.id}" && name = "${spec.name}"`)}`,
		{ token: admin }
	);
	let row = existing.items[0];
	if (!row) {
		const created = await call<{ id: string }>(options.url, '/api/bananasplit/groups', {
			method: 'POST',
			token: owner.token,
			body: {
				name: spec.name,
				information: spec.information,
				currency: spec.currency.symbol,
				currencyCode: spec.currency.code,
				participants: spec.people.map(({ name }) => ({ name })),
				me: spec.people.findIndex((person) => person.user === spec.owner)
			}
		});
		row = await call<GroupRow>(options.url, `/api/collections/groups/records/${created.id}`, {
			token: admin
		});
	}

	const participants = await call<{ items: { id: string; name: string }[] }>(
		options.url,
		`/api/collections/participants/records?perPage=200&filter=${filterOf(`group = "${row.id}"`)}`,
		{ token: owner.token }
	);
	const idOf = new Map(participants.items.map((p) => [p.name, p.id]));

	for (const person of spec.people) {
		if (!person.user || person.user === spec.owner) continue;
		const account = accounts[person.user];
		if (row.members.includes(account.id)) continue;
		await call(options.url, `/api/bananasplit/invite/${row.invite_key}/join`, {
			method: 'POST',
			token: account.token,
			body: { participantId: idOf.get(person.name) }
		});
	}
	return row;
}

function bodyOf(spec: Spec) {
	return {
		externalSource: SOURCE,
		externalId: spec.key,
		onConflict: 'skip',
		title: spec.title,
		amountDecimal: decimal(spec.amount),
		expenseDate: daysAgo(spec.daysAgo),
		paidBy: spec.paidBy,
		split: spec.split,
		category: spec.category,
		notes: spec.notes,
		isReimbursement: spec.reimbursement ?? false,
		originalAmountDecimal: spec.original ? decimal(spec.original.amount) : undefined,
		originalCurrency: spec.original?.currency,
		conversionRate: spec.original?.rate,
		recurrence: spec.recurrence ? { rule: spec.recurrence } : undefined
	};
}

type SeriesToSet = { group: string; owner: Account; id: string; state: 'paused' | 'ended' };

async function seedGroup(
	options: SeedOptions,
	admin: string,
	accounts: Record<UserKey, Account>,
	spec: GroupSpec,
	series: SeriesToSet[]
) {
	const row = await ensureGroup(options, admin, accounts, spec);
	const owner = accounts[spec.owner];
	let created = 0;
	let existing = 0;

	if (row.delete_at) {
		options.log?.(`${spec.name}: already scheduled for deletion, left as it is`);
		return { id: row.id, created, existing: spec.expenses.length };
	}

	const authorOf = (name: string) => {
		const person = spec.people.find((p) => p.name === name);
		return person?.user ? accounts[person.user] : owner;
	};

	for (const expense of spec.expenses) {
		const body = { ...bodyOf(expense), externalId: `${spec.key}:${expense.key}` };
		try {
			const answer = await call<{
				status: 'created' | 'exists' | 'updated';
				expense: { id: string; series?: string };
			}>(options.url, `/api/bananasplit/groups/${row.id}/expenses`, {
				method: 'POST',
				token: authorOf(expense.paidBy).token,
				body: body as Json
			});
			if (answer.status === 'created') created++;
			else existing++;
			if (expense.state && answer.expense.series) {
				series.push({ group: row.id, owner, id: answer.expense.series, state: expense.state });
			}
		} catch (err) {
			if (err instanceof HttpError && err.status === 410) existing++;
			else throw err;
		}
	}
	options.log?.(`${spec.name}: ${created} created, ${existing} already there`);

	if (spec.scheduleDeletion) {
		await call(options.url, `/api/bananasplit/groups/${row.id}/delete`, {
			method: 'POST',
			token: owner.token
		}).catch(async (err) => {
			if (!(err instanceof HttpError) || err.status !== 403) throw err;
			const at = new Date(Date.now() + DELETION_GRACE_DAYS * 86_400_000);
			await call(options.url, `/api/collections/groups/records/${row.id}`, {
				method: 'PATCH',
				token: admin,
				body: { delete_at: at.toISOString().replace('T', ' ') }
			});
		});
		options.log?.(`${spec.name}: scheduled for deletion`);
	}
	return { id: row.id, created, existing };
}

export async function seed(options: SeedOptions): Promise<SeedSummary> {
	const admin = await adminToken(options);
	const accounts = await ensureUsers(options, admin);
	const series: SeriesToSet[] = [];
	const summary: SeedSummary = { users: DEMO_USERS.length, groups: 0, created: 0, existing: 0 };

	for (const spec of groups(options.large ?? false)) {
		const result = await seedGroup(options, admin, accounts, spec, series);
		summary.groups++;
		summary.created += result.created;
		summary.existing += result.existing;
	}

	await call(options.url, '/api/crons/materializeRecurring', { method: 'POST', token: admin });
	for (const item of series) {
		await call(
			options.url,
			`/api/bananasplit/groups/${item.group}/series/${item.id}/${item.state === 'paused' ? 'pause' : 'stop'}`,
			{ method: 'POST', token: item.owner.token }
		);
	}
	options.log?.(`Recurring series generated and ${series.length} set paused or ended`);
	return summary;
}

export async function reset(options: SeedOptions): Promise<ResetSummary> {
	const admin = await adminToken(options);
	const summary: ResetSummary = { users: 0, groups: 0 };
	for (const user of DEMO_USERS) {
		const id = await findUser(options.url, admin, user.email);
		if (!id) continue;
		const owned = await call<{ items: { id: string }[] }>(
			options.url,
			`/api/collections/groups/records?perPage=500&fields=id&filter=${filterOf(`owner = "${id}"`)}`,
			{ token: admin }
		);
		for (const group of owned.items) {
			await call(options.url, `/api/collections/groups/records/${group.id}`, {
				method: 'DELETE',
				token: admin
			});
			summary.groups++;
		}
		await call(options.url, `/api/collections/users/records/${id}`, {
			method: 'DELETE',
			token: admin
		});
		summary.users++;
	}
	options.log?.(`Removed ${summary.users} demo users and ${summary.groups} groups`);
	return summary;
}

if (import.meta.main) {
	const args = new Set(process.argv.slice(2));
	const email = process.env.SUPERUSER_EMAIL;
	const password = process.env.SUPERUSER_PASSWORD;
	if (!email || !password) {
		console.error(
			'Set SUPERUSER_EMAIL and SUPERUSER_PASSWORD (a superuser of the running PocketBase), and PB_URL if it is not on http://127.0.0.1:8090.'
		);
		process.exit(1);
	}
	const options: SeedOptions = {
		url: (process.env.PB_URL ?? 'http://127.0.0.1:8090').replace(/\/$/, ''),
		superuser: { email, password },
		large: args.has('--large'),
		log: (line) => console.log(line)
	};
	try {
		if (args.has('--reset')) {
			await reset(options);
		} else {
			const summary = await seed(options);
			console.log(
				`Done: ${summary.groups} groups, ${summary.created} expenses created, ${summary.existing} already there.`
			);
			console.log(
				`Sign in as ${DEMO_USERS.map((u) => u.email).join(', ')} with the password ${DEMO_PASSWORD}.`
			);
		}
	} catch (err) {
		console.error(err instanceof Error ? err.message : err);
		process.exit(1);
	}
}
