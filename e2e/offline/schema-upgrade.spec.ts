import { createGroup, createUser } from '../api.js';
import { expect, test } from './fixtures.js';

// The first version of the mirror (SCHEMA_VERSIONS[0] in src/lib/db/database.ts), as Dexie writes
// it: IndexedDB version 10 for Dexie version 1.
const V1 = {
	groups: { keyPath: 'id', indexes: [] },
	participants: { keyPath: 'id', indexes: [['group', 'group']] },
	categories: { keyPath: 'id', indexes: [['key', 'key']] },
	expenses: {
		keyPath: 'id',
		indexes: [
			['group', 'group'],
			['[group+expense_date]', ['group', 'expense_date']],
			['series', 'series']
		]
	},
	recurring_series: { keyPath: 'id', indexes: [['group', 'group']] },
	activities: {
		keyPath: 'id',
		indexes: [
			['group', 'group'],
			['[group+time]', ['group', 'time']]
		]
	},
	prefs: { keyPath: 'id', indexes: [['group', 'group']] },
	documents: {
		keyPath: 'id',
		indexes: [
			['group', 'group'],
			['expense', 'expense']
		]
	},
	meta: { keyPath: 'key', indexes: [] }
};

test.describe('mirror schema upgrade', () => {
	test('a mirror from an older release is upgraded in place, keeping its rows', async ({
		device
	}) => {
		const owner = await createUser();
		const group = await createGroup(owner, { participants: [owner.name, 'Pat'] });
		const phone = await device(owner, {
			beforeFirstLoad: async (page) => {
				await page.evaluate(
					([name, userId, schema]) =>
						new Promise<void>((resolve, reject) => {
							const open = indexedDB.open(name, 10);
							open.onupgradeneeded = () => {
								const db = open.result;
								for (const [store, { keyPath, indexes }] of Object.entries(schema)) {
									const created = db.createObjectStore(store, { keyPath });
									for (const [index, path] of indexes as [string, string | string[]][]) {
										created.createIndex(index, path);
									}
								}
							};
							open.onsuccess = () => {
								const db = open.result;
								const tx = db.transaction('meta', 'readwrite');
								tx.objectStore('meta').put({ key: 'initialized', value: true });
								tx.objectStore('meta').put({ key: 'sentinel', value: userId });
								tx.oncomplete = () => {
									db.close();
									resolve();
								};
								tx.onerror = () => reject(tx.error);
							};
							open.onerror = () => reject(open.error);
						}),
					[`bananasplit:${owner.id}`, owner.id, V1] as const
				);
				await page.evaluate(
					(userId) => localStorage.setItem(`bananasplit:synced:${userId}`, '1'),
					owner.id
				);
			}
		});

		await expect(phone.page.getByRole('link', { name: group.name })).toBeVisible();
		const upgraded = await phone.page.evaluate(
			(name) =>
				new Promise<{ version: number; stores: string[]; sentinel: unknown }>((resolve, reject) => {
					const open = indexedDB.open(name);
					open.onerror = () => reject(open.error);
					open.onsuccess = () => {
						const db = open.result;
						const read = db.transaction('meta').objectStore('meta').get('sentinel');
						read.onsuccess = () => {
							const result = {
								version: db.version,
								stores: Array.from(db.objectStoreNames),
								sentinel: read.result?.value
							};
							db.close();
							resolve(result);
						};
					};
				}),
			`bananasplit:${owner.id}`
		);
		expect(upgraded.version).toBeGreaterThan(10);
		expect(upgraded.stores).toEqual(
			expect.arrayContaining(['outbox', 'summaries', 'pending_prefs'])
		);
		expect(upgraded.sentinel).toBe(owner.id);
	});
});
