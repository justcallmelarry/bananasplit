/// <reference types="node" />
import { ClientResponseError, type RecordModel } from 'pocketbase';
import { describe, expect, it } from 'vitest';
import { addGuest, createGroup, type TestUser } from './fixtures.js';
import { createUser } from './harness.js';

type Owed = { participant: string; shares: number; amount: number }[];
type Written = RecordModel & { expand: { expense_paid_for_via_expense: Owed } };

const expensesUrl = (groupId: string) => `/api/bananasplit/groups/${groupId}/expenses`;
const send = (user: TestUser, groupId: string, body: Record<string, unknown>) =>
	user.pb.send<Written>(expensesUrl(groupId), { method: 'POST', body });

async function failure(promise: Promise<unknown>) {
	try {
		await promise;
	} catch (err) {
		expect(err).toBeInstanceOf(ClientResponseError);
		const { status, response } = err as ClientResponseError;
		return { status, data: response.data as Record<string, { code: string; message: string }> };
	}
	throw new Error('expected a rejection');
}

async function setup(count = 3, fields: Record<string, unknown> = {}) {
	const owner = await createUser(undefined, { name: 'Anna' });
	const { group, participantOf } = await createGroup(owner, [], { name: 'Trip', ...fields });
	const people = [participantOf[owner.user.id]];
	for (let i = 1; i < count; i++) people.push(await addGuest(group, `Guest ${i}`));
	return { owner, group, people };
}

const owedOf = (expense: Written) =>
	[...expense.expand.expense_paid_for_via_expense]
		.sort((a, b) => a.participant.localeCompare(b.participant))
		.map((row) => [row.participant, row.shares, row.amount]);

describe('names, keys and decimal amounts', () => {
	it('creates the same expense as the raw payload', async () => {
		const s = await setup();
		const [anna, guest1, guest2] = s.people;
		const common = { expenseDate: '2026-09-01', title: 'Dinner' };
		const raw = await send(s.owner, s.group.id, {
			...common,
			id: 'rawexpense00001',
			amount: 1230,
			paidBy: anna.id,
			paidFor: s.people.map((p) => ({ participant: p.id, shares: 100 })),
			splitMode: 'EVENLY'
		});
		const friendly = await send(s.owner, s.group.id, {
			...common,
			id: 'rawexpense00001'.replace('raw', 'fri'),
			amountDecimal: '12.30',
			paidBy: 'Anna',
			category: 'uncategorized.general',
			split: { mode: 'EVENLY', participants: ['Anna', guest1.name, guest2.id] }
		});
		expect(friendly).toMatchObject({ amount: 1230, paid_by: anna.id, split_mode: 'EVENLY' });
		expect(friendly.category).toBe(raw.category);
		expect(owedOf(friendly)).toEqual(owedOf(raw));
	});

	it('answers 400 naming the unknown value and listing the valid ones', async () => {
		const s = await setup();
		const result = await failure(
			send(s.owner, s.group.id, {
				title: 'Dinner',
				amount: 1000,
				paidBy: 'Anne',
				split: { mode: 'EVENLY', participants: ['Anna'] },
				category: 'food.nothing'
			})
		);
		expect(result.status).toBe(400);
		expect(result.data.paidBy.message).toBe(
			'Unknown participant "Anne". Valid: Anna, Guest 1, Guest 2.'
		);
		expect(result.data.category.message).toContain('"food.nothing"');
	});

	it('parses decimals strictly against the group currency', async () => {
		const s = await setup(2);
		const body = (amountDecimal: unknown) => ({
			title: 'Dinner',
			amountDecimal,
			paidBy: 'Anna',
			split: { mode: 'EVENLY', participants: ['Anna'] }
		});
		for (const bad of ['12.345', '1,234.50', '12,30', 12.3, ' 12', '1e3']) {
			expect((await failure(send(s.owner, s.group.id, body(bad)))).status).toBe(400);
		}
		expect((await send(s.owner, s.group.id, body('1234.50'))).amount).toBe(123450);

		const yen = await setup(2, { currency: '¥', currency_code: 'JPY' });
		expect(
			(await failure(send(yen.owner, yen.group.id, body('500.5')))).data.amountDecimal.code
		).toBe('tooManyDecimals');
		expect((await send(yen.owner, yen.group.id, body('500'))).amount).toBe(500);
	});

	it('refuses the friendly and the raw form of a field together', async () => {
		const s = await setup(2);
		const base = { title: 'Dinner', paidBy: 'Anna' };
		const split = { mode: 'EVENLY', participants: ['Anna'] };
		const mismatch = await failure(
			send(s.owner, s.group.id, { ...base, amount: 1000, amountDecimal: '12.30', split })
		);
		expect(mismatch.data.amountDecimal.code).toBe('mismatch');
		const both = await failure(
			send(s.owner, s.group.id, {
				...base,
				amount: 1000,
				split,
				splitMode: 'EVENLY',
				paidFor: [{ participant: s.people[0].id, shares: 100 }]
			})
		);
		expect(both.data.split.code).toBe('conflictsWithRaw');
		const agree = await send(s.owner, s.group.id, {
			...base,
			amount: 1230,
			amountDecimal: '12.30',
			split
		});
		expect(agree.amount).toBe(1230);
	});

	it('works on update too', async () => {
		const s = await setup(2);
		const created = await send(s.owner, s.group.id, {
			title: 'Dinner',
			amountDecimal: '10.00',
			paidBy: 'Anna',
			split: { mode: 'EVENLY', participants: ['Anna', 'Guest 1'] }
		});
		const updated = await s.owner.pb.send<Written>(`${expensesUrl(s.group.id)}/${created.id}`, {
			method: 'PUT',
			body: {
				title: 'Dinner',
				amountDecimal: '11.00',
				paidBy: 'Guest 1',
				split: { mode: 'BY_SHARES', shares: { Anna: 1, 'Guest 1': 3 } }
			}
		});
		expect(updated).toMatchObject({ amount: 1100, split_mode: 'BY_SHARES' });
		expect(
			owedOf(updated)
				.map(([, shares]) => shares)
				.sort()
		).toEqual([100, 300]);
	});

	it('does not resolve names from another group', async () => {
		const mine = await setup(2);
		const other = await setup(2);
		const stranger = await addGuest(other.group, 'Zed');
		const result = await failure(
			send(mine.owner, mine.group.id, {
				title: 'Dinner',
				amount: 1000,
				paidBy: stranger.name,
				split: { mode: 'EVENLY', participants: ['Anna'] }
			})
		);
		expect(result.data.paidBy.code).toBe('invalid');
		const byId = await failure(
			send(mine.owner, mine.group.id, {
				title: 'Dinner',
				amount: 1000,
				paidBy: stranger.id,
				split: { mode: 'EVENLY', participants: ['Anna'] }
			})
		);
		expect(byId.data.paidBy.code).toBe('invalid');
	});
});

describe('every split form stores what the raw payload stores', () => {
	const MODES = ['EVENLY', 'BY_SHARES', 'BY_PERCENTAGE', 'BY_AMOUNT'] as const;

	/** Raw weights and the friendly text for them, for `count` people. */
	function weightsFor(mode: (typeof MODES)[number], count: number, amount: number) {
		if (mode === 'EVENLY') return { raw: Array(count).fill(100), text: Array(count).fill('') };
		if (mode === 'BY_SHARES') {
			const raw = Array.from({ length: count }, (_, i) => ((i % 3) + 1) * 100);
			return { raw, text: raw.map((n) => String(n / 100)) };
		}
		if (mode === 'BY_PERCENTAGE') {
			const base = Math.floor(10000 / count);
			const raw = Array(count).fill(base);
			raw[0] += 10000 - base * count;
			return { raw, text: raw.map((n) => (n / 100).toFixed(2)) };
		}
		const base = Math.floor(amount / count);
		const raw = Array(count).fill(base);
		raw[0] += amount - base * count;
		return { raw, text: raw.map((n) => (n / 100).toFixed(2)) };
	}

	for (const count of [2, 3, 7, 20]) {
		for (const mode of MODES) {
			it(`${mode} with ${count} participants`, async () => {
				const s = await setup(count);
				const amount = 1000 + count * 37;
				const { raw, text } = weightsFor(mode, count, amount);
				const common = { expenseDate: '2026-09-01', title: 'Split', paidBy: s.people[0].id };

				const rawResult = await send(s.owner, s.group.id, {
					...common,
					amount,
					splitMode: mode,
					paidFor: s.people.map((p, i) => ({ participant: p.id, shares: raw[i] }))
				});

				const key = { BY_SHARES: 'shares', BY_PERCENTAGE: 'percentages', BY_AMOUNT: 'amounts' }[
					mode as 'BY_SHARES'
				];
				const split =
					mode === 'EVENLY'
						? { mode, participants: s.people.map((p) => p.name) }
						: { mode, [key]: Object.fromEntries(s.people.map((p, i) => [p.name, text[i]])) };
				// The same expense rewritten from the friendly form: same id, so the same tie-breaks.
				const same = await s.owner.pb.send<Written>(`${expensesUrl(s.group.id)}/${rawResult.id}`, {
					method: 'PUT',
					body: { ...common, amountDecimal: (amount / 100).toFixed(2), split }
				});

				expect(same.amount).toBe(rawResult.amount);
				expect(same.split_mode).toBe(mode);
				expect(owedOf(same)).toEqual(owedOf(rawResult));
				expect(owedOf(same).reduce((sum, [, , owed]) => sum + Number(owed), 0)).toBe(amount);
			});
		}
	}
});

describe('GET /api/bananasplit/me', () => {
	it('describes the user, their groups with participants, and the categories', async () => {
		const s = await setup(3);
		const other = await setup(2);
		const me = await s.owner.pb.send<{
			user: { id: string; name: string; email: string };
			groups: {
				id: string;
				name: string;
				currencyCode: string;
				decimalDigits: number;
				owner: boolean;
				participants: { id: string; name: string; me: boolean }[];
			}[];
			categories: { id: string; key: string }[];
		}>('/api/bananasplit/me', { method: 'GET' });

		expect(me.user).toMatchObject({ id: s.owner.user.id, name: 'Anna' });
		expect(me.groups.map((g) => g.id)).toEqual([s.group.id]);
		expect(me.groups[0]).toMatchObject({
			name: 'Trip',
			currencyCode: 'EUR',
			decimalDigits: 2,
			owner: true
		});
		expect(me.groups[0].participants.map((p) => [p.name, p.me])).toEqual([
			['Anna', true],
			['Guest 1', false],
			['Guest 2', false]
		]);
		expect(me.categories.map((c) => c.key)).toContain('food-and-drink.groceries');
		expect(me.groups.map((g) => g.id)).not.toContain(other.group.id);
	});

	it('is for signed-in, verified accounts', async () => {
		const anonymous = await import('./harness.js').then((h) => h.client());
		expect((await failure(anonymous.send('/api/bananasplit/me', { method: 'GET' }))).status).toBe(
			401
		);
	});
});
