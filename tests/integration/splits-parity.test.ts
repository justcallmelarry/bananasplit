import { describe, expect, it } from 'vitest';
import { CORPUS_SIZE, generateCorpus, PARTICIPANT_POOL } from '#lib/splits/test/corpus.js';
import { readCorpusFixture } from '#lib/splits/test/corpus-fixture.js';
import { createGroup } from './fixtures.js';
import { adminClient, createUser } from './harness.js';

// The split engine as PocketBase runs it (goja, loaded from hooks/lib/splits.js) against the same
// corpus the Node and browser runtimes answer: every stored `expense_paid_for.amount` must equal
// the BigInt oracle's. bananasplit#59.

const CONCURRENCY = 8;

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

describe('split engine parity in the PocketBase runtime', () => {
	it(
		`stores exactly the oracle's owed amounts for ${CORPUS_SIZE} corpus cases`,
		{ timeout: 1_200_000 },
		async () => {
			const inputs = generateCorpus();
			const fixture = readCorpusFixture();
			const owner = await createUser(undefined, { name: 'Parity' });
			const { group } = await createGroup(owner);
			const admin = await adminClient();
			for (const id of PARTICIPANT_POOL) {
				await admin.collection('participants').create({ id, group: group.id, name: `P ${id}` });
			}

			await inBatches(inputs, async (input, index) => {
				await owner.pb.send(`/api/bananasplit/groups/${group.id}/expenses`, {
					method: 'POST',
					requestKey: null,
					body: {
						id: input.seed,
						expenseDate: '2026-09-01',
						title: `Parity ${index}`,
						amount: input.amount,
						paidBy: input.paidFor[0].participant,
						paidFor: input.paidFor,
						splitMode: input.splitMode
					}
				});
			});

			const stored = new Map<string, Map<string, number>>();
			const rows = await admin.collection('expense_paid_for').getFullList({
				filter: `expense.group = "${group.id}"`,
				fields: 'expense,participant,amount',
				batch: 1000,
				requestKey: null
			});
			for (const row of rows) {
				const owed = stored.get(row.expense) ?? new Map<string, number>();
				owed.set(row.participant, row.amount);
				stored.set(row.expense, owed);
			}

			const mismatches: string[] = [];
			inputs.forEach((input, index) => {
				const owed = stored.get(input.seed);
				const actual = owed ? [...owed.keys()].sort().map((id) => owed.get(id)) : null;
				if (JSON.stringify(actual) !== JSON.stringify(fixture.expected[index])) {
					mismatches.push(`#${index} ${input.splitMode} ${input.amount} n=${input.paidFor.length}`);
				}
			});
			expect(mismatches.slice(0, 10)).toEqual([]);
			expect(stored.size).toBe(inputs.length);
		}
	);
});
