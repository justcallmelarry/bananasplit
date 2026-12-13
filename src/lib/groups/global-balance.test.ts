import { describe, expect, it } from 'vitest';
import type { GroupRow } from '../db/types.js';
import { group } from '../repo/test-support.js';
import { buildGlobalBalance } from './global-balance.js';

const row = (id: string, fields: Partial<GroupRow> = {}): GroupRow => ({
	...group(id),
	name: id.toUpperCase(),
	...fields
});
const me = (...ids: string[]) => ids.map((id) => ({ group: id, user: 'u1' }));
const summary = (group: string, balance: number | undefined) => ({ group, balance });

describe('buildGlobalBalance', () => {
	it('leaves archived groups out of the total and the list', () => {
		const result = buildGlobalBalance({
			userId: 'u1',
			groups: [row('trip', { archived_at: '2026-06-01 00:00:00.000Z' }), row('flat')],
			participants: me('trip', 'flat'),
			summaries: [summary('trip', 9000), summary('flat', 400)],
			local: new Map([['trip', 9000]])
		});
		expect(result.map((r) => [r.key, r.total, r.groups.map((g) => g.groupId)])).toEqual([
			['USD', 400, ['flat']]
		]);
	});

	it('is empty when the only group with a balance is archived', () => {
		expect(
			buildGlobalBalance({
				userId: 'u1',
				groups: [row('trip', { archived_at: '2026-06-01 00:00:00.000Z' })],
				participants: me('trip'),
				summaries: [summary('trip', 9000)],
				local: new Map()
			})
		).toEqual([]);
	});

	it('adds groups of one currency and keeps currencies apart', () => {
		const result = buildGlobalBalance({
			userId: 'u1',
			groups: [
				row('a', { currency: '€', currency_code: 'EUR' }),
				row('b', { currency: '€', currency_code: 'EUR' }),
				row('c', { currency: '$', currency_code: 'USD' })
			],
			participants: me('a', 'b', 'c'),
			summaries: [summary('a', 1230), summary('b', -3000), summary('c', 400)],
			local: new Map()
		});
		expect(result.map((r) => [r.key, r.total])).toEqual([
			['EUR', -1770],
			['USD', 400]
		]);
		expect(result[0].groups.map((g) => [g.groupId, g.balance])).toEqual([
			['b', -3000],
			['a', 1230]
		]);
		expect(result[0].currency.code).toBe('EUR');
	});

	it('prefers the balance computed on the device over the server’s', () => {
		const [eur] = buildGlobalBalance({
			userId: 'u1',
			groups: [row('a'), row('b')],
			participants: me('a', 'b'),
			summaries: [summary('a', 100), summary('b', 100)],
			local: new Map([['a', 250]])
		});
		expect(eur.total).toBe(350);
	});

	it('uses a figure of zero from the device rather than falling back to the server', () => {
		expect(
			buildGlobalBalance({
				userId: 'u1',
				groups: [row('a')],
				participants: me('a'),
				summaries: [summary('a', 900)],
				local: new Map([['a', 0]])
			})
		).toEqual([]);
	});

	it('skips groups scheduled for deletion, without a participant of the user, or without a known balance', () => {
		const result = buildGlobalBalance({
			userId: 'u1',
			groups: [
				row('gone', { delete_at: '2030-01-01 00:00:00.000Z' }),
				row('unlinked'),
				row('unknown'),
				row('ok')
			],
			participants: [
				{ group: 'gone', user: 'u1' },
				{ group: 'unlinked', user: 'other' },
				{ group: 'unknown', user: 'u1' },
				{ group: 'ok', user: 'u1' }
			],
			summaries: [
				summary('gone', 500),
				summary('unlinked', 500),
				summary('unknown', undefined),
				summary('ok', 500)
			],
			local: new Map()
		});
		expect(result.flatMap((r) => r.groups.map((g) => g.groupId))).toEqual(['ok']);
	});

	it('leaves out settled groups and currencies, so an all-zero answer is empty', () => {
		expect(
			buildGlobalBalance({
				userId: 'u1',
				groups: [row('a'), row('b')],
				participants: me('a', 'b'),
				summaries: [summary('a', 0), summary('b', 0)],
				local: new Map()
			})
		).toEqual([]);
		const [eur] = buildGlobalBalance({
			userId: 'u1',
			groups: [row('a'), row('b')],
			participants: me('a', 'b'),
			summaries: [summary('a', 0), summary('b', 70)],
			local: new Map()
		});
		expect(eur.groups.map((g) => g.groupId)).toEqual(['b']);
	});

	it('shows a currency whose groups cancel out, with a total of zero', () => {
		const [eur] = buildGlobalBalance({
			userId: 'u1',
			groups: [row('a'), row('b')],
			participants: me('a', 'b'),
			summaries: [summary('a', 500), summary('b', -500)],
			local: new Map()
		});
		expect(eur.total).toBe(0);
		expect(eur.groups).toHaveLength(2);
	});

	it('never merges custom currencies with an ISO currency or with each other', () => {
		const result = buildGlobalBalance({
			userId: 'u1',
			groups: [
				row('a', { currency: 'pts', currency_code: '' }),
				row('b', { currency: 'pts', currency_code: '' }),
				row('c', { currency: 'EUR', currency_code: '' }),
				row('d', { currency: '€', currency_code: 'EUR' })
			],
			participants: me('a', 'b', 'c', 'd'),
			summaries: [summary('a', 1), summary('b', 2), summary('c', 4), summary('d', 8)],
			local: new Map()
		});
		expect(Object.fromEntries(result.map((r) => [r.key, r.total]))).toEqual({
			EUR: 8,
			'custom:EUR': 4,
			'custom:pts': 3
		});
	});
});
