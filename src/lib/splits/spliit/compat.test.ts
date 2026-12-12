import { describe, expect, it } from 'vitest';
import type { SplitMode } from '../../types.js';
import { computeOwed } from '../engine.js';
import golden from './spliit-golden.json' with { type: 'json' };
import { spliitShares, type SpliitShareInput } from './compat.js';

function expense(
	id: string,
	amount: number,
	paidFor: [string, number][],
	splitMode: SplitMode = 'EVENLY'
): SpliitShareInput {
	return {
		id,
		amount,
		splitMode,
		paidFor: paidFor.map(([participantId, shares]) => ({ participantId, shares }))
	};
}

const sum = (shares: Map<string, number>) =>
	Array.from(shares.values()).reduce((total, share) => total + share, 0);
const sorted = (shares: Map<string, number>) => Array.from(shares.values()).sort((a, b) => a - b);

// The cases of spliit-app/spliit's src/lib/shares.test.ts for `getExpenseShares`.
describe('spliitShares, with Spliit’s own cases', () => {
	it.each(['EVENLY', 'BY_SHARES', 'BY_PERCENTAGE', 'BY_AMOUNT'] as const)(
		'splits the whole amount and nothing more (%s)',
		(splitMode) => {
			const shares = spliitShares(
				expense(
					'e1',
					9500,
					[
						['alice', 1],
						['bob', 1],
						['carol', 1]
					],
					splitMode
				)
			);
			expect(sum(shares)).toBe(9500);
			expect(Array.from(shares.values()).every(Number.isInteger)).toBe(true);
		}
	);

	it('does not leave a stranded minor unit on an even split', () => {
		const shares = spliitShares(
			expense('e1', 9500, [
				['alice', 1],
				['bob', 1],
				['carol', 1]
			])
		);
		expect(sorted(shares)).toEqual([3166, 3167, 3167]);
	});

	it('ignores the stored shares in EVENLY mode', () => {
		const shares = spliitShares(
			expense('e1', 100, [
				['alice', 7],
				['bob', 1]
			])
		);
		expect(shares.get('alice')).toBe(50);
		expect(shares.get('bob')).toBe(50);
	});

	it('splits BY_SHARES proportionally', () => {
		const shares = spliitShares(
			expense(
				'e1',
				100,
				[
					['alice', 1],
					['bob', 2]
				],
				'BY_SHARES'
			)
		);
		expect(shares.get('alice')).toBe(33);
		expect(shares.get('bob')).toBe(67);
	});

	it('leaves exact BY_AMOUNT shares untouched', () => {
		const shares = spliitShares(
			expense(
				'e1',
				1000,
				[
					['alice', 333],
					['bob', 333],
					['carol', 334]
				],
				'BY_AMOUNT'
			)
		);
		expect([shares.get('alice'), shares.get('bob'), shares.get('carol')]).toEqual([333, 333, 334]);
	});

	it('normalises BY_PERCENTAGE shares that do not add up to 100%', () => {
		const shares = spliitShares(
			expense(
				'e1',
				100,
				[
					['alice', 6000],
					['bob', 2000]
				],
				'BY_PERCENTAGE'
			)
		);
		expect([shares.get('alice'), shares.get('bob')]).toEqual([75, 25]);
	});

	it('normalises BY_AMOUNT shares that do not add up to the amount', () => {
		const shares = spliitShares(
			expense(
				'e1',
				100,
				[
					['alice', 30],
					['bob', 30]
				],
				'BY_AMOUNT'
			)
		);
		expect(sum(shares)).toBe(100);
	});

	it('splits an income (negative amount) without losing a minor unit', () => {
		const shares = spliitShares(
			expense('e1', -9500, [
				['alice', 1],
				['bob', 1],
				['carol', 1]
			])
		);
		expect(sum(shares)).toBe(-9500);
		expect(sorted(shares)).toEqual([-3167, -3167, -3166]);
	});

	it('gives everyone nothing when the shares add up to zero', () => {
		const shares = spliitShares(
			expense(
				'e1',
				100,
				[
					['alice', 0],
					['bob', 0]
				],
				'BY_SHARES'
			)
		);
		expect([shares.get('alice'), shares.get('bob')]).toEqual([0, 0]);
	});

	it('handles an expense nobody was paid for', () => {
		expect(spliitShares(expense('e1', 100, [])).size).toBe(0);
	});

	it('does not depend on the order the participants come in', () => {
		const paidFor: [string, number][] = [
			['alice', 1],
			['bob', 1],
			['carol', 1]
		];
		expect(spliitShares(expense('e1', 100, [...paidFor].reverse()))).toEqual(
			spliitShares(expense('e1', 100, paidFor))
		);
	});

	it('does not always offer the leftover minor unit to the same participant', () => {
		const participants = ['alice', 'bob', 'carol'];
		const receivers = new Set<string>();
		for (let index = 0; index < 50; index++) {
			const shares = spliitShares(
				expense(
					`expense-${index}`,
					100,
					participants.map((id): [string, number] => [id, 1])
				)
			);
			for (const id of participants) if (shares.get(id) === 34) receivers.add(id);
		}
		expect(receivers).toEqual(new Set(participants));
	});

	it('starts at the first participant for an expense without an id', () => {
		const shares = spliitShares({
			amount: 100,
			splitMode: 'EVENLY',
			paidFor: [
				{ participantId: 'bob', shares: 1 },
				{ participantId: 'alice', shares: 1 },
				{ participantId: 'carol', shares: 1 }
			]
		});
		expect(shares.get('alice')).toBe(34);
		expect(sum(shares)).toBe(100);
	});
});

describe('spliitShares against Spliit itself', () => {
	type Golden = SpliitShareInput & { expected: Record<string, number> };
	const cases = golden.cases as unknown as Golden[];

	it('has cases of every mode, with incomes, mismatched sums and missing ids', () => {
		expect(new Set(cases.map((c) => c.splitMode)).size).toBe(4);
		expect(cases.some((c) => c.amount < 0)).toBe(true);
		expect(cases.some((c) => !c.id)).toBe(true);
		expect(cases.length).toBeGreaterThanOrEqual(150);
	});

	it.each(cases.map((c, i) => [i, c] as const))('case %i gives what Spliit gave', (_, c) => {
		const result = spliitShares(c);
		expect(Object.fromEntries(result)).toEqual(c.expected);
	});

	it('differs from the engine on some uneven splits, which is why it exists', () => {
		const differs = cases.filter((c) => {
			if (c.splitMode === 'BY_AMOUNT' && sum(new Map(Object.entries(c.expected))) !== c.amount) {
				return false;
			}
			try {
				const ours = computeOwed({
					seed: c.id || 'x',
					amount: c.amount,
					splitMode: c.splitMode,
					paidFor: c.paidFor.map((p) => ({ participant: p.participantId, shares: p.shares }))
				});
				return Object.entries(c.expected).some(([id, owed]) => ours.get(id) !== owed);
			} catch {
				return false;
			}
		});
		expect(differs.length).toBeGreaterThan(0);
	});
});
