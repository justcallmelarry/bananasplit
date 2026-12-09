import { ClientResponseError } from 'pocketbase';
import { describe, expect, it } from 'vitest';
import { client, createUser } from './harness.js';

describe('categories', () => {
	it("seeds Spliit's 44 categories with Uncategorized/General first", async () => {
		const { pb } = await createUser();
		const all = await pb.collection('categories').getFullList({ sort: 'sort_order' });
		expect(all).toHaveLength(44);
		expect(all[0]).toMatchObject({
			key: 'uncategorized.general',
			grouping: 'Uncategorized',
			name: 'General',
			sort_order: 0,
			spliit_id: 0
		});
		expect(new Set(all.map((c) => c.key)).size).toBe(44);
		expect(all.map((c) => c.spliit_id)).toEqual([...Array(44).keys()]);
		const keys = Object.fromEntries(all.map((c) => [c.spliit_id, c.key]));
		expect(keys[29]).toBe('transportation.bus-train');
		expect(keys[41]).toBe('utilities.tv-phone-internet');
		expect(keys[43]).toBe('life.donation');
		expect(new Set(all.map((c) => c.grouping))).toEqual(
			new Set([
				'Uncategorized',
				'Entertainment',
				'Food and Drink',
				'Home',
				'Life',
				'Transportation',
				'Utilities'
			])
		);
	});

	it('are hidden from guests and read-only for users', async () => {
		expect((await client().collection('categories').getList()).totalItems).toBe(0);

		const { pb } = await createUser();
		const first = (await pb.collection('categories').getList(1, 1)).items[0];
		for (const attempt of [
			() => pb.collection('categories').create({ key: 'x.y', grouping: 'X', name: 'Y' }),
			() => pb.collection('categories').update(first.id, { name: 'Changed' }),
			() => pb.collection('categories').delete(first.id)
		]) {
			await expect(attempt()).rejects.toSatisfy(
				(e) => e instanceof ClientResponseError && e.status === 403
			);
		}
	});
});
