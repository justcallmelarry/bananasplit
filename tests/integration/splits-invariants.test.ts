import type { RecordModel } from 'pocketbase';
import { describe, expect, it } from 'vitest';
import { generateCorpus, PARTICIPANT_POOL } from '#lib/splits/test/corpus.js';
import { oracleOwed } from '#lib/splits/test/oracle.js';
import { createGroup } from './fixtures.js';
import { adminClient, createUser } from './harness.js';

// Fuzzes the expense write routes with random valid payloads and checks, from the stored rows,
// what must hold for every expense whatever the input: the owed amounts add up to the expense,
// each is within one minor unit of the exact quota, an update replaces the rows exactly, and a
// rejected write leaves nothing behind. bananasplit#59.

const CASES = 2_000;
const UPDATES = 1_000;
const CONCURRENCY = 8;
const FUZZ_SEED = 0xf022;

type Row = { participant: string; shares: number; amount: number };

async function inBatches<T>(items: T[], run: (item: T, index: number) => Promise<void>) {
	let next = 0;
	await Promise.all(
		Array.from({ length: CONCURRENCY }, async () => {
			while (next < items.length) {
				const index = next++;
				await run(items[index], index);
			}
		})
	);
}

async function createSetup() {
	const owner = await createUser(undefined, { name: 'Fuzz' });
	const { group } = await createGroup(owner);
	const other = await createGroup(await createUser(undefined, { name: 'Other' }));
	const admin = await adminClient();
	for (const id of PARTICIPANT_POOL) {
		await admin.collection('participants').create({ id, group: group.id, name: `P ${id}` });
	}
	const foreign = await admin
		.collection('participants')
		.create({ group: other.group.id, name: 'Stranger' });
	return { owner, group, admin, foreign };
}

type Setup = Awaited<ReturnType<typeof createSetup>>;

// Participant ids are global, so every test in the file shares one group.
let shared: Promise<Setup> | undefined;
const setup = () => (shared ??= createSetup());

async function storedRows(s: Setup): Promise<Map<string, Row[]>> {
	const rows = await s.admin.collection('expense_paid_for').getFullList({
		filter: `expense.group = "${s.group.id}"`,
		fields: 'expense,participant,shares,amount',
		batch: 1000,
		requestKey: null
	});
	const byExpense = new Map<string, Row[]>();
	for (const row of rows) {
		const list = byExpense.get(row.expense) ?? [];
		list.push({ participant: row.participant, shares: row.shares, amount: row.amount });
		byExpense.set(row.expense, list);
	}
	return byExpense;
}

/** What must hold for the stored rows of one expense, in any split mode. */
function invariantFailures(
	expense: { amount: number; splitMode: string; paidFor: { participant: string }[] },
	rows: Row[] | undefined
): string[] {
	if (!rows) return ['no rows stored'];
	const failures: string[] = [];
	if (rows.length !== expense.paidFor.length) failures.push(`${rows.length} rows stored`);
	const stored = new Set(rows.map((row) => row.participant));
	for (const { participant } of expense.paidFor) {
		if (!stored.has(participant)) failures.push(`row of ${participant} missing`);
	}
	if (rows.reduce((sum, row) => sum + row.amount, 0) !== expense.amount) {
		failures.push('owed amounts do not add up to the amount');
	}
	if (expense.splitMode !== 'BY_AMOUNT') {
		const total = rows.reduce((sum, row) => sum + BigInt(row.shares), 0n);
		for (const row of rows) {
			const exact = BigInt(expense.amount) * BigInt(row.shares);
			const off = BigInt(row.amount) * total - exact;
			if ((off < 0n ? -off : off) >= total)
				failures.push(`${row.participant} is a unit or more off`);
		}
	}
	return failures;
}

const body = (input: ReturnType<typeof generateCorpus>[number], title: string) => ({
	expenseDate: '2026-09-01',
	title,
	amount: input.amount,
	paidBy: input.paidFor[0].participant,
	paidFor: input.paidFor,
	splitMode: input.splitMode
});

describe('split invariants on the expense write routes', () => {
	it(
		`hold for ${CASES} random creates and ${UPDATES} random updates`,
		{ timeout: 600_000 },
		async () => {
			const s = await setup();
			const base = `/api/bananasplit/groups/${s.group.id}/expenses`;
			const creates = generateCorpus(CASES, FUZZ_SEED);
			const replacements = generateCorpus(UPDATES, FUZZ_SEED + 1);

			await inBatches(creates, async (input, i) => {
				await s.owner.pb.send(base, {
					method: 'POST',
					requestKey: null,
					body: { id: input.seed, ...body(input, `Fuzz ${i}`) }
				});
			});

			let stored = await storedRows(s);
			const afterCreate = creates.flatMap((input) => {
				const failures = invariantFailures(input, stored.get(input.seed));
				return failures.map((failure) => `create ${input.seed}: ${failure}`);
			});
			expect(afterCreate.slice(0, 10)).toEqual([]);

			await inBatches(replacements, async (input, i) => {
				await s.owner.pb.send(`${base}/${creates[i].seed}`, {
					method: 'PUT',
					requestKey: null,
					body: { ...body(input, `Fuzz ${i} updated`), baseRev: 1 }
				});
			});

			stored = await storedRows(s);
			const afterUpdate: string[] = [];
			replacements.forEach((input, i) => {
				const id = creates[i].seed;
				const rows = stored.get(id);
				for (const failure of invariantFailures(input, rows)) {
					afterUpdate.push(`update ${id}: ${failure}`);
				}
				const expected = oracleOwed({ ...input, seed: id });
				for (const row of rows ?? []) {
					if (row.amount !== expected.get(row.participant)) {
						afterUpdate.push(`update ${id}: ${row.participant} differs from the oracle`);
					}
				}
			});
			expect(afterUpdate.slice(0, 10)).toEqual([]);

			const revs = await s.admin.collection('expenses').getFullList({
				filter: `group = "${s.group.id}" && title ~ "Fuzz"`,
				fields: 'id,rev,amount',
				batch: 1000,
				requestKey: null
			});
			const updated = new Set(replacements.map((_, i) => creates[i].seed));
			expect(revs.length).toBe(CASES);
			for (const expense of revs) expect(expense.rev).toBe(updated.has(expense.id) ? 2 : 1);
		}
	);

	describe('a rejected write leaves nothing behind', () => {
		const sample = generateCorpus(40, FUZZ_SEED + 2).filter((input) => input.paidFor.length >= 3);

		const breakers: Record<
			string,
			(payload: ReturnType<typeof body>, s: Setup) => ReturnType<typeof body>
		> = {
			'a BY_AMOUNT sum that is off by one': (payload) => ({
				...payload,
				splitMode: 'BY_AMOUNT',
				amount: payload.paidFor.length * 5 + 1,
				paidFor: payload.paidFor.map((row) => ({ ...row, shares: 5 }))
			}),
			'a zero share': (payload) => ({
				...payload,
				splitMode: 'BY_SHARES',
				paidFor: payload.paidFor.map((row, i) => ({ ...row, shares: i === 1 ? 0 : 100 }))
			}),
			'a negative share': (payload) => ({
				...payload,
				splitMode: 'BY_SHARES',
				paidFor: payload.paidFor.map((row, i) => ({ ...row, shares: i === 1 ? -100 : 100 }))
			}),
			'a participant of another group': (payload, s) => ({
				...payload,
				paidFor: [...payload.paidFor.slice(0, -1), { participant: s.foreign.id, shares: 100 }]
			}),
			'a payer of another group': (payload, s) => ({ ...payload, paidBy: s.foreign.id }),
			'a duplicated participant': (payload) => ({
				...payload,
				paidFor: [...payload.paidFor, payload.paidFor[0]]
			}),
			'a zero amount': (payload) => ({ ...payload, amount: 0 })
		};

		const totals = async (s: Setup) => ({
			expenses: (
				await s.admin
					.collection('expenses')
					.getList(1, 1, { filter: `group = "${s.group.id}"`, requestKey: null })
			).totalItems,
			rows: (
				await s.admin
					.collection('expense_paid_for')
					.getList(1, 1, { filter: `expense.group = "${s.group.id}"`, requestKey: null })
			).totalItems
		});

		it.each(Object.keys(breakers))('on create with %s', async (name) => {
			const s = await setup();
			const base = `/api/bananasplit/groups/${s.group.id}/expenses`;
			for (const [i, input] of sample.entries()) {
				const before = await totals(s);
				const payload = breakers[name](body(input, `Invalid ${i}`), s);
				await expect(
					s.owner.pb.send(base, { method: 'POST', requestKey: null, body: payload })
				).rejects.toMatchObject({ status: 400 });
				expect(await totals(s)).toEqual(before);
			}
		});

		it.each(Object.keys(breakers))('on update with %s', async (name) => {
			const s = await setup();
			const base = `/api/bananasplit/groups/${s.group.id}/expenses`;
			const victims: RecordModel[] = [];
			for (const [i, input] of sample.slice(0, 10).entries()) {
				victims.push(
					await s.owner.pb.send(base, {
						method: 'POST',
						requestKey: null,
						body: body(input, `Valid ${i}`)
					})
				);
			}
			const victimRows = async () => {
				const all = await storedRows(s);
				return victims.map((victim) => all.get(victim.id));
			};
			const before = await victimRows();
			const rowsBefore = await totals(s);
			for (const [i, input] of sample.slice(10, 20).entries()) {
				const payload = { ...breakers[name](body(input, `Invalid ${i}`), s), baseRev: 1 };
				await expect(
					s.owner.pb.send(`${base}/${victims[i % victims.length].id}`, {
						method: 'PUT',
						requestKey: null,
						body: payload
					})
				).rejects.toMatchObject({ status: 400 });
			}
			expect(await victimRows()).toEqual(before);
			expect(await totals(s)).toEqual(rowsBefore);
			const expenses = await s.admin.collection('expenses').getFullList({
				filter: `group = "${s.group.id}" && title ~ "Valid"`,
				fields: 'rev,title',
				requestKey: null
			});
			expect(expenses.every((expense) => expense.rev === 1)).toBe(true);
		});
	});
});
